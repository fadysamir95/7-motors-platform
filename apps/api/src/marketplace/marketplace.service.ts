import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { pageParams } from '../common/paging';
import { CAR_INTEREST_TYPE } from '../wholesale/wholesale.service';
import { CarListingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateListingDto } from './dto/create-listing.dto';
import { DEFAULT_LISTING_DAYS, EXTENDED_PREFIX, LISTING_MOVES_FROM, addDays } from './listing-state';
import { removeListingImages, saveListingImages } from './listing-images';
import { DEFAULT_SELLER_MESSAGE_TEMPLATE, SELLER_MESSAGE_TEMPLATE_KEY } from './seller-message-template';
import { cleanReportName, removeInspectionReport, saveInspectionReport } from './inspection-report';

/** The orders the public list accepts (`sortBy`); ties fall back to newest, then id, so paging is stable. */
const LISTING_SORTS: Record<string, Prisma.CarListingOrderByWithRelationInput[]> = {
  newest: [],
  priceAsc: [{ price: 'asc' }],
  priceDesc: [{ price: 'desc' }],
  mileageAsc: [{ mileage: 'asc' }],
  yearDesc: [{ year: 'desc' }],
};

/**
 * What a visitor may see of a listing. Never the seller, the account that created it, the rejection reason or the
 * moderators' history: those are internal. (The staff list and status changes use their own, fuller queries.)
 */
const PUBLIC_LISTING_SELECT = {
  id: true,
  year: true,
  price: true,
  mileage: true,
  transmission: true,
  fuelType: true,
  condition: true,
  color: true,
  inspectionGovernorate: true,
  inspectionAddress: true,
  trafficUnit: true,
  trimLevel: true,
  description: true,
  status: true,
  publishedAt: true,
  /** The seller's own document; the page says so and never calls the car "inspected". The file name is not exposed. */
  inspectionReportUrl: true,
  model: { select: { id: true, name: true, slug: true } },
  images: { orderBy: { sortOrder: 'asc' as const }, select: { id: true, url: true, sortOrder: true } },
} satisfies Prisma.CarListingSelect;

@Injectable()
export class MarketplaceService {
  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  async getSellerMessageTemplate() {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: SELLER_MESSAGE_TEMPLATE_KEY } });
    const saved = typeof row?.value === 'string' && row.value.trim() ? row.value : null;
    return { template: saved ?? DEFAULT_SELLER_MESSAGE_TEMPLATE, isDefault: saved === null, defaultTemplate: DEFAULT_SELLER_MESSAGE_TEMPLATE };
  }

  async setSellerMessageTemplate(template: string, userId?: string) {
    await this.prisma.systemSetting.upsert({
      where: { key: SELLER_MESSAGE_TEMPLATE_KEY },
      update: { value: template, updatedBy: userId },
      create: { key: SELLER_MESSAGE_TEMPLATE_KEY, value: template, updatedBy: userId },
    });
    return this.getSellerMessageTemplate();
  }

  async resetSellerMessageTemplate() {
    await this.prisma.systemSetting.deleteMany({ where: { key: SELLER_MESSAGE_TEMPLATE_KEY } });
    return this.getSellerMessageTemplate();
  }

  /**
   * Creates a listing waiting for review from the form fields and five to ten photos. Everything is checked before
   * anything is written, the photos are stored under generated names, and they are removed again if the row cannot be saved.
   * Only the reference is returned: the caller is usually an anonymous seller.
   */
  async createListing(userId: string | undefined, dto: CreateListingDto, files: { buffer: Buffer }[] = [], report?: { buffer: Buffer; originalname?: string }) {
    if (dto.year > new Date().getFullYear() + 1) throw new BadRequestException('year is in the future');
    const model = await this.prisma.vehicleModel.findUnique({ where: { id: dto.modelId }, select: { id: true } });
    if (!model) throw new BadRequestException('Unknown vehicle model');
    const urls = await saveListingImages(files.map((f) => f.buffer));
    let reportUrl: string | undefined;
    try {
      if (report) reportUrl = await saveInspectionReport(report.buffer);
    } catch (e) {
      await removeListingImages(urls);
      throw e;
    }

    let sellerId: string | undefined;
    if (userId) {
      const profile = await this.prisma.customerProfile.findUnique({ where: { userId }, select: { id: true } });
      sellerId = profile?.id;
    }
    let listing: { id: string; status: string; createdAt: Date; year: number; price: unknown };
    try {
      listing = await this.prisma.carListing.create({
        data: {
          sellerId,
          createdBy: userId,
          modelId: dto.modelId,
          year: dto.year,
          price: dto.price,
          mileage: dto.mileage,
          transmission: dto.transmission,
          fuelType: dto.fuelType,
          condition: dto.condition,
          color: dto.color,
          sellerPhone: dto.sellerPhone,
          sellerName: dto.sellerName,
          trafficUnit: dto.trafficUnit,
          trimLevel: dto.trimLevel,
          inspectionAddress: dto.inspectionAddress,
          description: dto.description,
          status: 'PENDING_REVIEW',
          inspectionReportUrl: reportUrl,
          inspectionReportName: reportUrl ? cleanReportName(report?.originalname) : undefined,
          images: { create: urls.map((url, i) => ({ url, sortOrder: i })) },
        },
        select: { id: true, status: true, createdAt: true, year: true, price: true },
      });
    } catch (e) {
      await removeListingImages(urls);
      await removeInspectionReport(reportUrl);
      throw e;
    }
    await this.notifications.notifyStaff({
      type: 'CAR_LISTING_SUBMITTED',
      title: 'New car listing to review',
      body: `${listing.year} · ${listing.price} EGP`,
      data: { listingId: listing.id },
    });
    return { id: listing.id, status: listing.status, createdAt: listing.createdAt };
  }

  async listPublic(query: any) {
    const { modelId, year, minPrice, maxPrice, mileage, transmission, fuelType, sortBy, page = 1, limit = 20 } = query;
    // Only the listed orders are accepted; anything else is a client mistake, not a database error.
    if (sortBy !== undefined && (typeof sortBy !== 'string' || !Object.prototype.hasOwnProperty.call(LISTING_SORTS, sortBy))) {
      throw new BadRequestException(`sortBy must be one of: ${Object.keys(LISTING_SORTS).join(', ')}`);
    }
    // Past its end date a listing is hidden at once, even before the hourly job marks it EXPIRED.
    const where: any = { status: 'PUBLISHED', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] };
    if (modelId) {
      // Choosing a model (Megane) also finds the cars listed under its versions (Megane 2, 3, 4).
      const children = await this.prisma.vehicleModel.findMany({ where: { parentId: String(modelId) }, select: { id: true } });
      where.modelId = children.length ? { in: [String(modelId), ...children.map((c) => c.id)] } : String(modelId);
    }
    if (year) where.year = Number(year);
    if (transmission) where.transmission = transmission;
    if (fuelType) where.fuelType = fuelType;
    if (minPrice || maxPrice) {
      where.price = {};
      if (minPrice) where.price.gte = Number(minPrice);
      if (maxPrice) where.price.lte = Number(maxPrice);
    }
    if (mileage) where.mileage = { lte: Number(mileage) };
    const { skip, take, page: pageNo, limit: pageSize } = pageParams(page, limit, 20);
    const [items, total] = await Promise.all([
      this.prisma.carListing.findMany({
        where,
        select: PUBLIC_LISTING_SELECT,
        orderBy: [...LISTING_SORTS[sortBy ?? 'newest'], { createdAt: 'desc' }, { id: 'asc' }],
        skip,
        take,
      }),
      this.prisma.carListing.count({ where }),
    ]);
    return { items, total, page: pageNo, limit: pageSize };
  }

  /**
   * Listings by id, in the order asked, for the comparison table. Only listings a visitor can see in the list (published and
   * not past their end date): a sold, expired, paused or unknown one is left out, so the page drops it by itself. Same
   * public fields as every other public read.
   */
  async publicListingsByIds(ids: string) {
    const unique = [...new Set(ids.toLowerCase().split(','))];
    const rows = await this.prisma.carListing.findMany({
      where: { id: { in: unique }, status: 'PUBLISHED', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      select: PUBLIC_LISTING_SELECT,
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return unique.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => r !== undefined);
  }

  /** One listing for the public page: only published ones, or sold ones so that an old link shows "sold" instead of an error. */
  async getPublicListing(id: string) {
    const listing = await this.prisma.carListing.findFirst({
      where: { id, OR: [{ status: 'SOLD' }, { status: 'PUBLISHED', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }] },
      select: PUBLIC_LISTING_SELECT,
    });
    if (!listing) throw new NotFoundException('Listing not found');
    return listing;
  }

  async getListing(id: string) {
    const l = await this.prisma.carListing.findUnique({
      where: { id },
      include: { images: { orderBy: { sortOrder: 'asc' } }, model: true, statusHistory: true },
    });
    if (!l) throw new NotFoundException('Listing not found');
    return l;
  }

  /**
   * How many "I am interested" requests each car has had (all of them, open or closed: it measures demand, not work
   * left). They are stored as wholesale requests of type CAR_INTEREST whose item's partCode is `car:<listing id>`, so
   * this reads them in one grouped query, never one per listing. Staff only: the public list never carries it.
   */
  private async interestCounts(listingIds: string[]): Promise<Map<string, number>> {
    if (listingIds.length === 0) return new Map();
    const rows = await this.prisma.wholesaleRequestItem.groupBy({
      by: ['partCode'],
      where: { partCode: { in: listingIds.map((id) => `car:${id}`) }, request: { businessType: CAR_INTEREST_TYPE } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [(r.partCode as string).slice(4), r._count._all]));
  }

  async listAdmin(query: any) {
    const { status, sortBy, page = 1, limit = 50 } = query;
    if (sortBy !== undefined && sortBy !== 'newest' && sortBy !== 'interest') throw new BadRequestException('sortBy must be one of: newest, interest');
    const where: any = {};
    if (status) where.status = status;
    if (query.id !== undefined) where.id = String(query.id);
    const { skip, take, page: pageNo, limit: pageSize } = pageParams(page, limit, 50);
    // The latest history line tells the staff page whether an extension can still be undone.
    const include = { images: { orderBy: { sortOrder: 'asc' as const } }, model: true, seller: true, statusHistory: { orderBy: { createdAt: 'desc' as const }, take: 1, select: { note: true } } };

    if (sortBy === 'interest') {
      // The count is not a column, so order the (bounded) matching ids by it first, then load only the page asked for.
      const all = await this.prisma.carListing.findMany({ where, select: { id: true }, orderBy: { createdAt: 'desc' }, take: 2000 });
      const counts = await this.interestCounts(all.map((l) => l.id));
      const ordered = all.map((l) => l.id).sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0)); // stable: ties stay newest first
      const ids = ordered.slice(skip, skip + take);
      const rows = await this.prisma.carListing.findMany({ where: { id: { in: ids } }, include });
      const byId = new Map(rows.map((r) => [r.id, r]));
      const items = ids.map((id) => ({ ...byId.get(id)!, interestCount: counts.get(id) ?? 0 }));
      return { items, total: all.length, page: pageNo, limit: pageSize };
    }

    const [rows, total] = await Promise.all([
      this.prisma.carListing.findMany({ where, include, orderBy: { createdAt: 'desc' }, skip, take }),
      this.prisma.carListing.count({ where }),
    ]);
    const counts = await this.interestCounts(rows.map((r) => r.id));
    return { items: rows.map((r) => ({ ...r, interestCount: counts.get(r.id) ?? 0 })), total, page: pageNo, limit: pageSize };
  }

  /**
   * Moves a listing to a new status if that move is allowed (listing-state.ts). The change is one conditional update on
   * the status the listing has now, so a repeat or a concurrent click cannot apply twice (409), and the history row is
   * written in the same transaction. Leaving SOLD clears the sold date; republishing keeps the first publish date.
   */
  async updateStatus(id: string, status: CarListingStatus, note?: string, userId?: string, rejectionReason?: string, days?: number) {
    const listing = await this.prisma.carListing.findUnique({ where: { id }, select: { id: true, status: true, publishedAt: true, expiresAt: true } });
    if (!listing) throw new NotFoundException('Listing not found');
    const from = LISTING_MOVES_FROM[status];
    if (!from.includes(listing.status)) throw new ConflictException(`A ${listing.status} listing cannot become ${status}`);

    const data: Prisma.CarListingUpdateManyMutationInput = { status };
    if (status === 'PUBLISHED' && (listing.status === 'APPROVED' || listing.status === 'REJECTED' || !listing.publishedAt)) data.publishedAt = new Date();
    const now = new Date();
    if (status === 'PUBLISHED') {
      // Undoing "sold" keeps the time that was left, unless the staff pick a new period (or none is left).
      const keep = listing.status === 'SOLD' && days === undefined && listing.expiresAt && listing.expiresAt > now;
      if (!keep) data.expiresAt = addDays(now, days ?? DEFAULT_LISTING_DAYS);
    }
    if (status === 'APPROVED' && listing.status === 'PUBLISHED') data.expiresAt = null; // taken off the site: a new period starts when it is published again
    if (status === 'SOLD') data.soldAt = new Date();
    if (listing.status === 'SOLD') data.soldAt = null;
    if (rejectionReason) data.rejectionReason = rejectionReason;
    if (status !== 'REJECTED' && listing.status === 'REJECTED') data.rejectionReason = null;

    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.carListing.updateMany({ where: { id, status: listing.status }, data });
      if (claimed.count !== 1) throw new ConflictException('The listing was changed by someone else, reload and try again');
      await tx.carListingStatusHistory.create({ data: { listingId: id, status, note, changedBy: userId } });
      return tx.carListing.findUniqueOrThrow({ where: { id } });
    });
  }

  /**
   * Adds days to a published listing: from its end date, or from now if that has passed. The update only applies if the
   * end date is still what was read, so two simultaneous clicks cannot both be counted from the same date (409).
   */
  async extendListing(id: string, days: number, userId?: string) {
    const listing = await this.prisma.carListing.findUnique({ where: { id }, select: { id: true, status: true, expiresAt: true } });
    if (!listing) throw new NotFoundException('Listing not found');
    if (listing.status !== 'PUBLISHED') throw new ConflictException('Only a published listing can be extended');
    const now = new Date();
    const base = listing.expiresAt && listing.expiresAt > now ? listing.expiresAt : now;
    const next = addDays(base, days);
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.carListing.updateMany({ where: { id, status: 'PUBLISHED', expiresAt: listing.expiresAt }, data: { expiresAt: next } });
      if (claimed.count !== 1) throw new ConflictException('The listing was changed by someone else, reload and try again');
      // The note keeps the dates before and after, which is what undoExtension needs to put things back.
      await tx.carListingStatusHistory.create({ data: { listingId: id, status: 'PUBLISHED', note: `${EXTENDED_PREFIX}${days} days (was ${listing.expiresAt ? listing.expiresAt.toISOString() : 'none'}, now ${next.toISOString()})`, changedBy: userId } });
      return tx.carListing.findUniqueOrThrow({ where: { id } });
    });
  }

  /**
   * Takes back the latest extension: only while it is still the last thing that happened to the listing and the end date
   * is still the one it set, and it puts the end date back to what it was. A second undo has nothing to undo (409).
   */
  async undoExtension(id: string, userId?: string) {
    const listing = await this.prisma.carListing.findUnique({
      where: { id },
      select: { id: true, status: true, expiresAt: true, statusHistory: { orderBy: { createdAt: 'desc' }, take: 1, select: { note: true } } },
    });
    if (!listing) throw new NotFoundException('Listing not found');
    const match = /^Extended by \d+ days \(was (none|[^,]+), now ([^)]+)\)$/.exec(listing.statusHistory[0]?.note ?? '');
    if (listing.status !== 'PUBLISHED' || !match || !listing.expiresAt || listing.expiresAt.toISOString() !== match[2]) {
      throw new ConflictException('There is no extension to undo');
    }
    const previous = match[1] === 'none' ? null : new Date(match[1]);
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.carListing.updateMany({ where: { id, status: 'PUBLISHED', expiresAt: listing.expiresAt }, data: { expiresAt: previous } });
      if (claimed.count !== 1) throw new ConflictException('The listing was changed by someone else, reload and try again');
      await tx.carListingStatusHistory.create({ data: { listingId: id, status: 'PUBLISHED', note: 'Extension undone', changedBy: userId } });
      return tx.carListing.findUniqueOrThrow({ where: { id } });
    });
  }

  /** Marks published listings past their end date as EXPIRED (one history row each). Returns how many were expired. */
  async expireOverdue(limit = 200): Promise<number> {
    const now = new Date();
    const due = await this.prisma.carListing.findMany({ where: { status: 'PUBLISHED', expiresAt: { lte: now } }, select: { id: true }, take: limit });
    let n = 0;
    for (const { id } of due) {
      const done = await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.carListing.updateMany({ where: { id, status: 'PUBLISHED', expiresAt: { lte: now } }, data: { status: 'EXPIRED' } });
        if (claimed.count !== 1) return false;
        await tx.carListingStatusHistory.create({ data: { listingId: id, status: 'EXPIRED', note: 'Publishing period ended' } });
        return true;
      });
      if (done) n++;
    }
    return n;
  }

  /** Deletes a listing for good: the row, its photo and history rows (cascade) and the files it stored. */
  async deleteListing(id: string) {
    const listing = await this.prisma.carListing.findUnique({ where: { id }, select: { id: true, inspectionReportUrl: true, images: { select: { url: true } } } });
    if (!listing) throw new NotFoundException('Listing not found');
    await this.prisma.carListing.delete({ where: { id } });
    await removeListingImages(listing.images.map((i) => i.url));
    await removeInspectionReport(listing.inspectionReportUrl);
    return { deleted: true };
  }
}
