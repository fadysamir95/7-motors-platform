import { Controller, Delete, Get, Header, Post, Patch, Put, Body, Param, Query, UseGuards, Req, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { MarketplaceService } from './marketplace.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MAX_REPORT_BYTES } from './inspection-report';
import { CreateListingDto } from './dto/create-listing.dto';
import { ExtendListingDto, UpdateListingStatusDto } from './dto/update-listing-status.dto';
import { ListingIdsQueryDto } from './dto/listing-ids-query.dto';
import { UpdateConfirmationTemplateDto } from '../bookings/dto/confirmation-template.dto';
import { LISTING_PHOTO_MAX } from './listing-images';

@Controller('marketplace')
export class MarketplaceController {
  constructor(private service: MarketplaceService) {}

  @Get('listings')
  listPublic(@Query() query: any) {
    return this.service.listPublic(query);
  }

  /** The cars picked for comparison. Declared before listings/:id so "by-ids" is not read as an id. */
  @Get('listings/by-ids')
  @Header('Cache-Control', 'public, max-age=30')
  byIds(@Query() query: ListingIdsQueryDto) {
    return this.service.publicListingsByIds(query.ids);
  }

  @Get('listings/:id')
  get(@Param('id') id: string) {
    return this.service.getPublicListing(id);
  }

  @Post('listings')
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @UseGuards(OptionalJwtAuthGuard)
  @UseInterceptors(
    FileFieldsInterceptor([{ name: 'photos', maxCount: LISTING_PHOTO_MAX }, { name: 'report', maxCount: 1 }], {
      limits: { fileSize: MAX_REPORT_BYTES, files: LISTING_PHOTO_MAX + 1, fields: 16 },
    }),
  )
  create(@Req() req: any, @Body() dto: CreateListingDto, @UploadedFiles() files?: { photos?: { buffer: Buffer }[]; report?: { buffer: Buffer; originalname?: string }[] }) {
    return this.service.createListing(req.user?.id, dto, files?.photos ?? [], files?.report?.[0]);
  }

  /** The saved WhatsApp text for a customer who offered a car (declared before the :id routes). */
  @Get('admin/seller-message-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'MARKETPLACE_MODERATOR')
  sellerMessageTemplate() {
    return this.service.getSellerMessageTemplate();
  }

  @Put('admin/seller-message-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'MARKETPLACE_MODERATOR')
  saveSellerMessageTemplate(@Body() dto: UpdateConfirmationTemplateDto, @CurrentUser() user: { id: string }) {
    return this.service.setSellerMessageTemplate(dto.template, user.id);
  }

  /** Goes back to the built-in text. */
  @Delete('admin/seller-message-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'MARKETPLACE_MODERATOR')
  resetSellerMessageTemplate() {
    return this.service.resetSellerMessageTemplate();
  }

  @Get('admin/listings')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'MARKETPLACE_MODERATOR')
  listAdmin(@Query() query: any) {
    return this.service.listAdmin(query);
  }

  @Patch('admin/listings/:id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'MARKETPLACE_MODERATOR')
  updateStatus(@Param('id') id: string, @Body() body: UpdateListingStatusDto, @CurrentUser() user: any) {
    return this.service.updateStatus(id, body.status, body.note, user?.id, body.rejectionReason, body.days);
  }

  @Patch('admin/listings/:id/extend')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'MARKETPLACE_MODERATOR')
  extend(@Param('id') id: string, @Body() body: ExtendListingDto, @CurrentUser() user: any) {
    return this.service.extendListing(id, body.days, user?.id);
  }

  @Patch('admin/listings/:id/undo-extension')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'MARKETPLACE_MODERATOR')
  undoExtension(@Param('id') id: string, @CurrentUser() user: any) {
    return this.service.undoExtension(id, user?.id);
  }

  @Delete('admin/listings/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN')
  remove(@Param('id') id: string) {
    return this.service.deleteListing(id);
  }
}
