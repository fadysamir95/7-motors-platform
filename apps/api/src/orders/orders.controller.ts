import { Controller, Delete, ForbiddenException, Get, Post, Patch, Put, Body, Headers, Param, ParseUUIDPipe, Query, UseGuards, Req } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { Throttle } from '@nestjs/throttler';
import { CheckoutDto, SetShippingDto } from './dto/checkout.dto';
import { MarkPaymentDto, UpdateOrderStatusDto } from './dto/update-order.dto';
import { TrackOrderDto } from './dto/track-order.dto';
import { UpdateConfirmationTemplateDto } from '../bookings/dto/confirmation-template.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

@Controller('orders')
export class OrdersController {
  constructor(private service: OrdersService) {}

  @Post('checkout')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseGuards(OptionalJwtAuthGuard)
  checkout(@Req() req: any, @Body() dto: CheckoutDto, @Headers('x-session-id') sessionId?: string) {
    const userId = req.user?.id;
    return this.service.checkout(userId, dto, sessionId);
  }

  /** Public order tracking: order number plus phone (a POST so the phone never appears in a URL or a log). */
  @Post('track')
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  track(@Body() dto: TrackOrderDto) {
    return this.service.track(dto.orderNumber, dto.phone);
  }

  @Get('me/list')
  @UseGuards(JwtAuthGuard)
  myOrders(@CurrentUser() user: any) {
    return this.service.listMine(user.id);
  }

  /** The saved order-confirmation WhatsApp text (declared before :id). */
  @Get('confirmation-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER')
  confirmationTemplate() {
    return this.service.getConfirmationTemplate();
  }

  @Put('confirmation-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN')
  saveConfirmationTemplate(@Body() dto: UpdateConfirmationTemplateDto, @CurrentUser() user: { id: string }) {
    return this.service.setConfirmationTemplate(dto.template, user.id);
  }

  /** Goes back to the built-in text. */
  @Delete('confirmation-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN')
  resetConfirmationTemplate() {
    return this.service.resetConfirmationTemplate();
  }

  /** Order confirmation for the buyer: the owner's account, or the guest's token in the x-order-token header. */
  @Get(':id/confirmation')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @UseGuards(OptionalJwtAuthGuard)
  confirmation(@Param('id', ParseUUIDPipe) id: string, @Req() req: any, @Headers('x-order-token') token?: string) {
    return this.service.getConfirmation(id, req.user ?? null, token);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER')
  list(@Query() query: any) {
    return this.service.listOrders(query);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER')
  get(@Param('id') id: string) {
    return this.service.getOrder(id);
  }

  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER')
  updateStatus(@Param('id') id: string, @Body() body: UpdateOrderStatusDto, @CurrentUser() user: any) {
    // The order follow-up account ships and takes returns; cancelling an order is the administrators' decision.
    if (body.status === 'CANCELLED' && !user.roles.some((r: string) => r === 'SUPER_ADMIN' || r === 'ADMIN')) {
      throw new ForbiddenException('Only an administrator can cancel an order');
    }
    return this.service.updateStatus(id, body.status, body.note, user?.id);
  }

  /** Staff enter the delivery fee when it is known; the server recomputes the total. */
  /** Staff opened the order confirmation on WhatsApp (recorded once; a repeat answers 200). */
  @Post(':id/whatsapp-confirmed')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER')
  whatsappConfirmed(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: { id: string }) {
    return this.service.markWhatsAppConfirmed(id, user?.id);
  }

  @Patch(':id/shipping')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER')
  setShipping(@Param('id', ParseUUIDPipe) id: string, @Body() body: SetShippingDto, @CurrentUser() user: any) {
    return this.service.setShipping(id, body.shippingFee, user?.id);
  }

  @Post(':id/payment')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN')
  markPayment(@Param('id') id: string, @Body() body: MarkPaymentDto, @CurrentUser() user: any) {
    return this.service.markPayment(id, body.status, body.providerRef, user?.id);
  }
}
