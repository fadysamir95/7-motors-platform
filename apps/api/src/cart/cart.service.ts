import { randomBytes } from 'crypto';
import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_CART_QUANTITY } from './dto/cart-item.dto';

/** What a guest session id looks like. Only the server makes new ones; this just refuses junk before it reaches the database. */
export const SESSION_ID_RE = /^[A-Za-z0-9_-]{32,64}$/;

@Injectable()
export class CartService {
  constructor(private prisma: PrismaService) {}

  /** Creates a guest cart and returns its secret id (256 random bits). */
  async createGuestSession() {
    const sessionId = randomBytes(32).toString('base64url');
    await this.prisma.cart.create({ data: { sessionId } });
    return sessionId;
  }

  async getOrCreateCart(userId?: string, sessionId?: string) {
    if (userId) {
      let cart = await this.prisma.cart.findUnique({ where: { userId } });
      if (!cart) cart = await this.prisma.cart.create({ data: { userId } });
      return cart;
    }
    if (sessionId) {
      // A guest cart exists only if the server made it: an unknown id is refused, never turned into a new cart.
      if (!SESSION_ID_RE.test(sessionId)) throw new BadRequestException('Invalid cart session');
      const cart = await this.prisma.cart.findUnique({ where: { sessionId } });
      if (!cart) throw new BadRequestException('Invalid cart session');
      return cart;
    }
    throw new BadRequestException('Sign in or start a cart session first');
  }

  async getCart(userId?: string, sessionId?: string) {
    const cart = await this.getOrCreateCart(userId, sessionId);
    return this.prisma.cart.findUnique({
      where: { id: cart.id },
      include: { items: { include: { product: { include: { translations: true, images: true, inventory: true } } } } },
    });
  }

  async addItem(userId: string | undefined, sessionId: string | undefined, productId: string, quantity: number) {
    const cart = await this.getOrCreateCart(userId, sessionId);
    const product = await this.prisma.product.findUnique({ where: { id: productId }, include: { inventory: true } });
    if (!product || !product.isActive || !product.isPublished) throw new NotFoundException('Product not found');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_CART_QUANTITY) throw new BadRequestException('Invalid quantity');
    // A part with nothing available cannot be put in the cart (the shop shows it as unavailable; checkout re-checks the quantity).
    if (!product.inventory || product.inventory.stock - product.inventory.reserved <= 0) throw new ConflictException({ statusCode: 409, error: 'Conflict', message: 'This part is out of stock', code: 'OUT_OF_STOCK' });
    // One atomic statement adds to an existing line (no read-then-write), then a line is held at the cap.
    const item = await this.prisma.cartItem.upsert({
      where: { cartId_productId: { cartId: cart.id, productId } },
      create: { cartId: cart.id, productId, quantity },
      update: { quantity: { increment: quantity } },
    });
    if (item.quantity > MAX_CART_QUANTITY) {
      return this.prisma.cartItem.update({ where: { id: item.id }, data: { quantity: MAX_CART_QUANTITY } });
    }
    return item;
  }

  async updateItem(userId: string | undefined, sessionId: string | undefined, itemId: string, quantity: number) {
    const cart = await this.getOrCreateCart(userId, sessionId);
    const item = await this.prisma.cartItem.findFirst({ where: { id: itemId, cartId: cart.id } });
    if (!item) throw new NotFoundException('Cart item not found');
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_CART_QUANTITY) throw new BadRequestException('Invalid quantity');
    if (quantity === 0) return this.prisma.cartItem.delete({ where: { id: itemId } });
    return this.prisma.cartItem.update({ where: { id: itemId }, data: { quantity } });
  }

  async removeItem(userId: string | undefined, sessionId: string | undefined, itemId: string) {
    const cart = await this.getOrCreateCart(userId, sessionId);
    const item = await this.prisma.cartItem.findFirst({ where: { id: itemId, cartId: cart.id } });
    if (!item) throw new NotFoundException('Cart item not found');
    return this.prisma.cartItem.delete({ where: { id: itemId } });
  }

  /**
   * Moves a guest cart into the signed-in account's cart (called right after sign-in).
   * The guest cart is claimed by deleting it inside the transaction, so two simultaneous calls cannot add its lines twice
   * (the loser finds nothing). A part that is no longer on sale is dropped; a merged line is held at the cap.
   */
  async mergeGuestCart(userId: string, sessionId: string | undefined) {
    if (!sessionId || !SESSION_ID_RE.test(sessionId)) throw new BadRequestException('Invalid cart session');
    return this.prisma.$transaction(async (tx) => {
      const guest = await tx.cart.findUnique({ where: { sessionId }, include: { items: { include: { product: { select: { isActive: true, isPublished: true } } } } } });
      if (!guest || guest.userId) return { merged: 0 }; // unknown or already merged: nothing to do
      const claimed = await tx.cart.deleteMany({ where: { id: guest.id } });
      if (claimed.count === 0) return { merged: 0 };
      let account = await tx.cart.findUnique({ where: { userId } });
      if (!account) account = await tx.cart.create({ data: { userId } });
      let merged = 0;
      for (const line of guest.items) {
        if (!line.product.isActive || !line.product.isPublished) continue;
        const item = await tx.cartItem.upsert({
          where: { cartId_productId: { cartId: account.id, productId: line.productId } },
          create: { cartId: account.id, productId: line.productId, quantity: Math.min(line.quantity, MAX_CART_QUANTITY) },
          update: { quantity: { increment: line.quantity } },
        });
        if (item.quantity > MAX_CART_QUANTITY) await tx.cartItem.update({ where: { id: item.id }, data: { quantity: MAX_CART_QUANTITY } });
        merged += 1;
      }
      return { merged };
    });
  }

  async clear(userId?: string, sessionId?: string) {
    const cart = await this.getOrCreateCart(userId, sessionId);
    await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    return { success: true };
  }
}
