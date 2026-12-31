import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { pageParams } from '../common/paging';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { phoneKey } from '../orders/phone';
import { CreatePartsRequestDto } from './dto/create-parts-request.dto';
import { CreateStockAlertDto } from './dto/create-stock-alert.dto';
import { CreateCarInterestDto } from './dto/create-car-interest.dto';
import { CreateWholesaleRequestDto, UpdateWholesaleStatusDto } from './dto/create-wholesale-request.dto';
import { CreateMaintenanceContractDto } from './dto/create-maintenance-contract.dto';
import { CONTRACT_TEMPLATE_KEY, DEFAULT_CONTRACT_TEMPLATE } from './contract-template';

/** Marks wholesale rows that came from the shopper "can't find my part" form, so staff can tell them apart. */
export const PARTS_REQUEST_TYPE = 'PARTS_REQUEST';

/** Marks "let me know when this part is back" requests. The item carries the part SKU in `partCode`. */
export const STOCK_ALERT_TYPE = 'STOCK_ALERT';

/** Marks "I am interested in this car" requests. The item's `partCode` is `car:<listing id>`. */
export const CAR_INTEREST_TYPE = 'CAR_INTEREST';

/** Marks a company asking for a maintenance contract. The single item's quantity is the number of cars. */
export const MAINTENANCE_CONTRACT_TYPE = 'MAINTENANCE_CONTRACT';

/** A waiting shopper stays counted until staff close the request. */
const OPEN_ALERT_STATUSES = ['NEW', 'CONTACTED'] as const;

@Injectable()
export class WholesaleService {
  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  async createRequest(dto: CreateWholesaleRequestDto) {
    const req = await this.prisma.wholesaleRequest.create({
      data: {
        businessName: dto.businessName,
        contactPerson: dto.contactPerson,
        phone: dto.phone,
        whatsapp: dto.whatsapp,
        email: dto.email,
        city: dto.city,
        address: dto.address,
        businessType: dto.businessType,
        notes: dto.notes,
        items: {
          create: dto.items.map((i) => ({
            productName: i.productName,
            partCode: i.partCode,
            modelId: i.modelId,
            quantity: i.quantity,
            notes: i.notes,
          })),
        },
      },
      include: { items: true },
    });
    await this.notifications.notifyStaff({
      type: 'WHOLESALE_REQUEST',
      title: 'New wholesale request',
      body: `${dto.businessName}${dto.city ? ` · ${dto.city}` : ''}`,
      data: { kind: 'wholesale', requestId: req.id },
    });
    return req;
  }

  async createMaintenanceContract(dto: CreateMaintenanceContractDto) {
    const req = await this.prisma.wholesaleRequest.create({
      data: {
        businessName: dto.companyName,
        contactPerson: dto.contactPerson,
        phone: dto.phone,
        whatsapp: dto.whatsapp,
        businessType: MAINTENANCE_CONTRACT_TYPE,
        items: { create: [{ productName: 'سيارات للصيانة', quantity: dto.carsCount }] },
      },
      select: { id: true, status: true, createdAt: true },
    });
    await this.notifications.notifyStaff({
      type: 'WHOLESALE_REQUEST',
      title: 'New maintenance contract request',
      body: `${dto.companyName} · ${dto.carsCount}`,
      data: { kind: 'maintenance-contract', requestId: req.id },
    });
    return req;
  }

  async getContractTemplate() {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: CONTRACT_TEMPLATE_KEY } });
    const saved = typeof row?.value === 'string' && row.value.trim() ? row.value : null;
    return { template: saved ?? DEFAULT_CONTRACT_TEMPLATE, isDefault: saved === null, defaultTemplate: DEFAULT_CONTRACT_TEMPLATE };
  }

  async setContractTemplate(template: string, userId?: string) {
    await this.prisma.systemSetting.upsert({
      where: { key: CONTRACT_TEMPLATE_KEY },
      update: { value: template, updatedBy: userId },
      create: { key: CONTRACT_TEMPLATE_KEY, value: template, updatedBy: userId },
    });
    return this.getContractTemplate();
  }

  async resetContractTemplate() {
    await this.prisma.systemSetting.deleteMany({ where: { key: CONTRACT_TEMPLATE_KEY } });
    return this.getContractTemplate();
  }

  async createPartsRequest(dto: CreatePartsRequestDto) {
    if (dto.modelId) {
      const model = await this.prisma.vehicleModel.findUnique({ where: { id: dto.modelId }, select: { id: true } });
      if (!model) throw new BadRequestException('Unknown vehicle model');
    }
    const req = await this.prisma.wholesaleRequest.create({
      data: {
        businessName: dto.fullName,
        contactPerson: dto.fullName,
        phone: dto.phone,
        email: dto.email,
        businessType: PARTS_REQUEST_TYPE,
        notes: dto.notes,
        items: { create: [{ productName: dto.partName, modelId: dto.modelId, quantity: dto.quantity ?? 1, notes: dto.notes }] },
      },
      select: { id: true, status: true, createdAt: true },
    });
    await this.notifications.notifyStaff({
      type: 'WHOLESALE_REQUEST',
      title: 'New parts request',
      body: dto.partName,
      data: { kind: 'parts', requestId: req.id },
    });
    // Only the reference is returned: the submitted contact details are not echoed back to an anonymous caller.
    return req;
  }

  /**
   * A shopper asks to be contacted when an out-of-stock part is back. Only for parts that are on sale and really out of
   * stock; the same phone asking again for the same part gets the existing request back instead of a duplicate.
   */
  async createStockAlert(dto: CreateStockAlertDto) {
    const product = await this.prisma.product.findUnique({
      where: { id: dto.productId },
      select: {
        sku: true,
        isActive: true,
        isPublished: true,
        translations: { select: { locale: true, name: true } },
        inventory: { select: { stock: true, reserved: true } },
      },
    });
    if (!product || !product.isActive || !product.isPublished) throw new NotFoundException('Part not found');
    if ((product.inventory?.stock ?? 0) - (product.inventory?.reserved ?? 0) > 0) throw new ConflictException('This part is in stock');

    const key = phoneKey(dto.phone);
    const waiting = await this.prisma.wholesaleRequest.findMany({
      where: { businessType: STOCK_ALERT_TYPE, status: { in: [...OPEN_ALERT_STATUSES] }, items: { some: { partCode: product.sku } } },
      select: { id: true, status: true, createdAt: true, phone: true },
    });
    const existing = key ? waiting.find((w) => phoneKey(w.phone) === key) : undefined;
    if (existing) return { id: existing.id, status: existing.status, createdAt: existing.createdAt };

    const name = product.translations.find((t) => t.locale === 'ar')?.name ?? product.translations[0]?.name ?? product.sku;
    const req = await this.prisma.wholesaleRequest.create({
      data: {
        businessName: dto.fullName,
        contactPerson: dto.fullName,
        phone: dto.phone,
        email: dto.email,
        businessType: STOCK_ALERT_TYPE,
        items: { create: [{ productName: name, partCode: product.sku, quantity: 1 }] },
      },
      select: { id: true, status: true, createdAt: true },
    });
    await this.notifications.notifyStaff({
      type: 'WHOLESALE_REQUEST',
      title: 'Back-in-stock request',
      body: `${name} (${product.sku})`,
      data: { kind: 'stock-alert', requestId: req.id },
    });
    return req;
  }

  /**
   * A buyer asks to be contacted about one car. Only for a listing that is published (a sold, pending or unknown one is
   * refused: sold 409, the rest the same 404). The same phone asking again about the same car while the request is still
   * open gets the existing request back. Staff are told the car only, never the buyer's contact details.
   */
  async createCarInterest(dto: CreateCarInterestDto) {
    const listing = await this.prisma.carListing.findUnique({
      where: { id: dto.listingId },
      select: { id: true, year: true, price: true, status: true, model: { select: { name: true } } },
    });
    if (!listing || (listing.status !== 'PUBLISHED' && listing.status !== 'SOLD')) throw new NotFoundException('Listing not found');
    if (listing.status === 'SOLD') throw new ConflictException('This car has been sold');

    const marker = `car:${listing.id}`;
    const key = phoneKey(dto.phone);
    const waiting = await this.prisma.wholesaleRequest.findMany({
      where: { businessType: CAR_INTEREST_TYPE, status: { in: [...OPEN_ALERT_STATUSES] }, items: { some: { partCode: marker } } },
      select: { id: true, status: true, createdAt: true, phone: true },
    });
    const existing = key ? waiting.find((w) => phoneKey(w.phone) === key) : undefined;
    if (existing) return { id: existing.id, status: existing.status, createdAt: existing.createdAt };

    const name = `${listing.model?.name ?? 'Car'} ${listing.year}`;
    const req = await this.prisma.wholesaleRequest.create({
      data: {
        businessName: dto.fullName,
        contactPerson: dto.fullName,
        phone: dto.phone,
        email: dto.email,
        businessType: CAR_INTEREST_TYPE,
        items: { create: [{ productName: name, partCode: marker, quantity: 1, notes: `${listing.price.toString()} EGP` }] },
      },
      select: { id: true, status: true, createdAt: true },
    });
    await this.notifications.notifyStaff({
      type: 'WHOLESALE_REQUEST',
      title: 'Car interest',
      body: name,
      data: { kind: 'car-interest', requestId: req.id },
    });
    return req;
  }

  /** How many shoppers are waiting for each part (by SKU). Counts only: no contact details. */
  async stockAlertSummary() {
    const rows = await this.prisma.wholesaleRequestItem.groupBy({
      by: ['partCode'],
      where: { partCode: { not: null }, request: { businessType: STOCK_ALERT_TYPE, status: { in: [...OPEN_ALERT_STATUSES] } } },
      _count: { _all: true },
    });
    return rows.map((r) => ({ sku: r.partCode as string, waiting: r._count._all }));
  }

  async listRequests(query: any) {
    const { status, type, page = 1, limit = 50 } = query;
    const where: any = {};
    if (query.id !== undefined) where.id = String(query.id);
    if (status) where.status = status;
    // "parts" = shoppers asking for a part that is not in the catalog; "wholesale" = everything else.
    if (type === 'parts') where.businessType = PARTS_REQUEST_TYPE;
    if (type === 'alerts') where.businessType = STOCK_ALERT_TYPE;
    if (type === 'cars') where.businessType = CAR_INTEREST_TYPE;
    if (type === 'contracts') where.businessType = MAINTENANCE_CONTRACT_TYPE;
    if (type === 'wholesale') where.OR = [{ businessType: null }, { businessType: { notIn: [PARTS_REQUEST_TYPE, STOCK_ALERT_TYPE, CAR_INTEREST_TYPE, MAINTENANCE_CONTRACT_TYPE] } }];
    const { skip, take, page: pageNo, limit: pageSize } = pageParams(page, limit, 50);
    const [items, total] = await Promise.all([
      this.prisma.wholesaleRequest.findMany({
        where,
        include: { items: true },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.wholesaleRequest.count({ where }),
    ]);
    return { items, total, page: pageNo, limit: pageSize };
  }

  async getRequest(id: string) {
    const r = await this.prisma.wholesaleRequest.findUnique({ where: { id }, include: { items: true, quotations: true, notesHistory: true } });
    if (!r) throw new NotFoundException('Request not found');
    return r;
  }

  async updateStatus(id: string, status: UpdateWholesaleStatusDto['status'], note?: string, userId?: string) {
    await this.getRequest(id);
    const updated = await this.prisma.wholesaleRequest.update({ where: { id }, data: { status } });
    if (note) await this.prisma.wholesaleNote.create({ data: { requestId: id, note, createdBy: userId } });
    return updated;
  }

  async addNote(id: string, note: string, userId?: string) {
    await this.getRequest(id);
    return this.prisma.wholesaleNote.create({ data: { requestId: id, note, createdBy: userId } });
  }

  async addQuotation(id: string, amount: number | undefined, details: string | undefined, userId?: string) {
    await this.getRequest(id);
    return this.prisma.wholesaleQuotation.create({ data: { requestId: id, amount, details, createdBy: userId } });
  }
}
