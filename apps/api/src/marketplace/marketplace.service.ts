import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { pageParams } from '../common/paging';
import { CarListingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateListingDto } from './dto/create-listing.dto';
import { LISTING_MOVES_FROM } from './listing-state';
import { removeListingImages, saveListingImages } from './listing-images';
import { cleanReportName, removeInspectionReport, saveInspectionReport } from './inspection-report';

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

  /**
   * Creates a listing waiting for review from the form fields and exactly five photos. Everything is checked before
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
    const { modelId, year, minPrice, maxPrice, mileage, transmission, fuelType, page = 1, limit = 20 } = query;
    const where: any = { status: 'PUBLISHED' };
    if (modelId) where.modelId = modelId;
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
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.carListing.count({ where }),
    ]);
    return { items, total, page: pageNo, limit: pageSize };
  }

  /** One listing for the public page: only published ones, or sold ones so that an old link shows "sold" instead of an error. */
  async getPublicListing(id: string) {
    const listing = await this.prisma.carListing.findFirst({ where: { id, status: { in: ['PUBLISHED', 'SOLD'] } }, select: PUBLIC_LISTING_SELECT });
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

  async listAdmin(query: any) {
    const { status, page = 1, limit = 50 } = query;
    const where: any = {};
    if (status) where.status = status;
    const { skip, take, page: pageNo, limit: pageSize } = pageParams(page, limit, 50);
    const [items, total] = await Promise.all([
      this.prisma.carListing.findMany({
        where,
        include: { images: { orderBy: { sortOrder: 'asc' } }, model: true, seller: true },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.carListing.count({ where }),
    ]);
    return { items, total, page: pageNo, limit: pageSize };
  }

  /**
   * Moves a listing to a new status if that move is allowed (listing-state.ts). The change is one conditional update on
   * the status the listing has now, so a repeat or a concurrent click cannot apply twice (409), and the history row is
   * written in the same transaction. Leaving SOLD clears the sold date; republishing keeps the first publish date.
   */
  async updateStatus(id: string, status: CarListingStatus, note?: string, userId?: string, rejectionReason?: string) {
    const listing = await this.prisma.carListing.findUnique({ where: { id }, select: { id: true, status: true, publishedAt: true } });
    if (!listing) throw new NotFoundException('Listing not found');
    const from = LISTING_MOVES_FROM[status];
    if (!from.includes(listing.status)) throw new ConflictException(`A ${listing.status} listing cannot become ${status}`);

    const data: Prisma.CarListingUpdateManyMutationInput = { status };
    if (status === 'PUBLISHED' && (listing.status === 'APPROVED' || listing.status === 'REJECTED' || !listing.publishedAt)) data.publishedAt = new Date();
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
}
