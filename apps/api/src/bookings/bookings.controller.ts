import { Controller, Delete, Get, Post, Patch, Put, Body, Headers, Param, ParseIntPipe, ParseUUIDPipe, Query, UseGuards, Req } from '@nestjs/common';
import { BookingsService } from './bookings.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { Throttle } from '@nestjs/throttler';
import { TrackBookingDto } from './dto/track-booking.dto';
import { SlotsQueryDto } from './dto/slots-query.dto';
import { UpdateBusinessHourDto } from './dto/business-hour.dto';
import { UpdateConfirmationTemplateDto } from './dto/confirmation-template.dto';
import { BlockSlotDto, CreateBlockDto, RemoveBlockQueryDto } from './dto/block.dto';
import { BookingSummaryQueryDto, CompleteBookingDto, DueMaintenanceQueryDto, ListBookingsQueryDto, UpdateBookingStatusDto } from './dto/booking-admin.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ManualBookingDto } from './dto/manual-booking.dto';

@Controller('bookings')
export class BookingsController {
  constructor(private service: BookingsService) {}

  @Get('service-types')
  serviceTypes() {
    return this.service.listServiceTypes();
  }

  /** Public booking tracking: reference plus phone (a POST so the phone never appears in a URL or a log). */
  @Post('track')
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  track(@Body() dto: TrackBookingDto) {
    return this.service.track(dto.bookingRef, dto.phone);
  }

  /** The weekly opening hours, public so the booking page can say why a day has no appointments. */
  @Get('business-hours')
  businessHours() {
    return this.service.listBusinessHours();
  }

  @Put('business-hours/:day')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  setBusinessHours(@Param('day', ParseIntPipe) day: number, @Body() dto: UpdateBusinessHourDto) {
    return this.service.setBusinessHour(day, dto);
  }

  @Get('slots')
  slots(@Query() query: SlotsQueryDto) {
    return this.service.availableSlots(query.date);
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @UseGuards(OptionalJwtAuthGuard)
  create(@Req() req: any, @Body() dto: CreateBookingDto, @Headers('x-order-token') orderToken?: string) {
    return this.service.createBooking(req.user?.id, dto, orderToken);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  list(@Query() query: ListBookingsQueryDto) {
    return this.service.listBookings(query);
  }

  /** Counts by status for one day (default today, Cairo time). Declared before :id so it is not read as an id. */
  @Get('summary')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  summary(@Query() query: BookingSummaryQueryDto) {
    return this.service.summary(query.date);
  }

  /** Tomorrow's bookings for the reminder list (declared before :id so "reminders" is not read as an id). */
  @Get('reminders')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  reminders() {
    return this.service.listReminders();
  }

  /** Customers whose last visit is old enough for the next maintenance (declared before :id). */
  @Get('due-maintenance')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  dueMaintenance(@Query() query: DueMaintenanceQueryDto) {
    return this.service.listDueMaintenance(query.months);
  }

  /** The saved booking-confirmation WhatsApp text (declared before :id). */
  @Get('confirmation-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  confirmationTemplate() {
    return this.service.getConfirmationTemplate();
  }

  @Put('confirmation-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  saveConfirmationTemplate(@Body() dto: UpdateConfirmationTemplateDto, @CurrentUser() user: { id: string }) {
    return this.service.setConfirmationTemplate(dto.template, user.id);
  }

  /** Goes back to the built-in text. */
  @Delete('confirmation-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  resetConfirmationTemplate() {
    return this.service.resetConfirmationTemplate();
  }

  /** Upcoming blocked hours (declared before :id so "blocks" is not read as an id). */
  @Get('done-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  doneTemplate() {
    return this.service.getDoneTemplate();
  }

  @Put('done-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  saveDoneTemplate(@Body() dto: UpdateConfirmationTemplateDto, @CurrentUser() user: { id: string }) {
    return this.service.setDoneTemplate(dto.template, user.id);
  }

  @Delete('done-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  resetDoneTemplate() {
    return this.service.resetDoneTemplate();
  }

  /** Staff record a visit themselves, whether or not an online slot is free. */
  @Post('manual')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  createManual(@Body() dto: ManualBookingDto, @CurrentUser() user: { id: string }) {
    return this.service.createManual(dto, user.id);
  }

  @Get('blocks')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  blocks() {
    return this.service.listBlocks();
  }

  @Post('blocks')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  createBlock(@Body() body: CreateBlockDto, @CurrentUser() user: any) {
    return this.service.blockRange(body, user?.id);
  }

  @Delete('blocks')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  removeBlock(@Query() query: RemoveBlockQueryDto) {
    return this.service.unblockRange(query);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  get(@Param('id') id: string) {
    return this.service.getBooking(id);
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  updateStatus(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateBookingStatusDto, @CurrentUser() user: any) {
    return this.service.updateStatus(id, body.status, body.note, user?.id);
  }

  /** One click: the service was done. A cancelled, rejected or already completed booking answers 409. */
  @Post(':id/complete')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  complete(@Param('id', ParseUUIDPipe) id: string, @Body() body: CompleteBookingDto, @CurrentUser() user: any) {
    return this.service.complete(id, user?.id, body.note);
  }

  /** The team opened the reminder for this booking. Once only: a repeat answers 409. */
  @Post(':id/reminded')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  reminded(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.service.markReminded(id, user?.id);
  }

  /** The team opened the next-maintenance reminder for this completed visit. Once only: a repeat answers 409. */
  @Post(':id/maintenance-reminded')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  maintenanceReminded(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: { id: string }) {
    return this.service.markMaintenanceReminded(id, user?.id);
  }

  /** Staff opened the confirmation message on WhatsApp for this booking (recorded once; a repeat answers 200). */
  @Post(':id/whatsapp-confirmed')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  whatsappConfirmed(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: any) {
    return this.service.markWhatsAppConfirmed(id, user?.id);
  }

  @Post('block-slot')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER')
  blockSlot(@Body() body: BlockSlotDto, @CurrentUser() user: any) {
    return this.service.blockSlot(body.date, body.startTime, body.reason, user?.id);
  }
}
