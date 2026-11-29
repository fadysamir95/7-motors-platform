import { Controller, Get, Post, Patch, Body, Param, Query, UseGuards, Req, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { MarketplaceService } from './marketplace.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MAX_IMAGE_BYTES } from '../vehicles/vehicle-images';
import { CreateListingDto } from './dto/create-listing.dto';
import { LISTING_PHOTO_COUNT } from './listing-images';

@Controller('marketplace')
export class MarketplaceController {
  constructor(private service: MarketplaceService) {}

  @Get('listings')
  listPublic(@Query() query: any) {
    return this.service.listPublic(query);
  }

  @Get('listings/:id')
  get(@Param('id') id: string) {
    return this.service.getPublicListing(id);
  }

  @Post('listings')
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  @UseGuards(OptionalJwtAuthGuard)
  @UseInterceptors(FilesInterceptor('photos', LISTING_PHOTO_COUNT, { limits: { fileSize: MAX_IMAGE_BYTES, files: LISTING_PHOTO_COUNT, fields: 12 } }))
  create(@Req() req: any, @Body() dto: CreateListingDto, @UploadedFiles() photos?: { buffer: Buffer }[]) {
    return this.service.createListing(req.user?.id, dto, photos ?? []);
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
  updateStatus(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.service.updateStatus(id, body.status, body.note, user?.id, body.rejectionReason);
  }
}
