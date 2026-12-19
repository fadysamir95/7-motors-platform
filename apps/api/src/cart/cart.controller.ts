import { BadRequestException, Controller, Get, Post, Patch, Delete, Body, Headers, Param, ParseUUIDPipe, UseGuards, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CartService } from './cart.service';
import { AddCartItemDto, UpdateCartItemDto } from './dto/cart-item.dto';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@Controller('cart')
export class CartController {
  constructor(private service: CartService) {}

  /** Who owns the cart: the signed-in account, or the guest session sent in the x-session-id header (never in the URL). */
  private ids(req: any, sessionId?: string) {
    return { userId: req.user?.id as string | undefined, sessionId };
  }

  /** Starts a guest cart. The id is made by the server (the browser cannot choose it) and is the guest's only credential. */
  @Post('session')
  @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  async session() {
    return { sessionId: await this.service.createGuestSession() };
  }

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  get(@Req() req: any, @Headers('x-session-id') sessionId?: string) {
    const { userId, sessionId: sid } = this.ids(req, sessionId);
    return this.service.getCart(userId, sid);
  }

  /** After sign-in: moves this browser's guest cart (x-session-id) into the account's cart. */
  @Post('merge')
  @UseGuards(JwtAuthGuard)
  merge(@Req() req: any, @Headers('x-session-id') sessionId?: string) {
    return this.service.mergeGuestCart(req.user.id as string, sessionId);
  }

  @Post('items')
  @UseGuards(OptionalJwtAuthGuard)
  addItem(@Req() req: any, @Headers('x-session-id') sessionId: string | undefined, @Body() body: AddCartItemDto) {
    const { userId, sessionId: sid } = this.ids(req, sessionId);
    return this.service.addItem(userId, sid, body.productId, body.quantity ?? 1);
  }

  @Patch('items/:id')
  @UseGuards(OptionalJwtAuthGuard)
  updateItem(@Req() req: any, @Headers('x-session-id') sessionId: string | undefined, @Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateCartItemDto) {
    if (body.quantity === undefined) throw new BadRequestException('quantity is required');
    const { userId, sessionId: sid } = this.ids(req, sessionId);
    return this.service.updateItem(userId, sid, id, body.quantity);
  }

  @Delete('items/:id')
  @UseGuards(OptionalJwtAuthGuard)
  removeItem(@Req() req: any, @Headers('x-session-id') sessionId: string | undefined, @Param('id', ParseUUIDPipe) id: string) {
    const { userId, sessionId: sid } = this.ids(req, sessionId);
    return this.service.removeItem(userId, sid, id);
  }

  @Delete()
  @UseGuards(OptionalJwtAuthGuard)
  clear(@Req() req: any, @Headers('x-session-id') sessionId?: string) {
    const { userId, sessionId: sid } = this.ids(req, sessionId);
    return this.service.clear(userId, sid);
  }
}
