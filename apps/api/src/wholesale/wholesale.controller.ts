import { Controller, Get, Post, Patch, Put, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { WholesaleService } from './wholesale.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Throttle } from '@nestjs/throttler';
import { CreateMaintenanceContractDto } from './dto/create-maintenance-contract.dto';
import { UpdateConfirmationTemplateDto } from '../bookings/dto/confirmation-template.dto';
import { CreatePartsRequestDto } from './dto/create-parts-request.dto';
import { CreateStockAlertDto } from './dto/create-stock-alert.dto';
import { CreateCarInterestDto } from './dto/create-car-interest.dto';
import { AddWholesaleNoteDto, AddWholesaleQuotationDto, CreateWholesaleRequestDto, UpdateWholesaleStatusDto } from './dto/create-wholesale-request.dto';

@Controller('wholesale')
export class WholesaleController {
  constructor(private service: WholesaleService) {}

  /** Public form: validated and rate limited (5 requests per 10 minutes per address). */
  @Post('requests')
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  create(@Body() dto: CreateWholesaleRequestDto) {
    return this.service.createRequest(dto);
  }

  /** Public: a shopper asks for a part that is not in the catalog. Staff see it in the wholesale request list. */
  @Post('parts-requests')
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  createPartsRequest(@Body() dto: CreatePartsRequestDto) {
    return this.service.createPartsRequest(dto);
  }

  /** Public: "tell me when this part is back". Only for parts that are out of stock; rate limited like the other public forms. */
  @Post('stock-alerts')
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  createStockAlert(@Body() dto: CreateStockAlertDto) {
    return this.service.createStockAlert(dto);
  }

  /** Public: "I am interested in this car". Only for a published listing; rate limited like the other public forms. */
  @Post('car-interest')
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  createCarInterest(@Body() dto: CreateCarInterestDto) {
    return this.service.createCarInterest(dto);
  }

  /** Public: a company asks for a maintenance contract. Rate limited like the other public forms. */
  @Post('maintenance-contracts')
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  createMaintenanceContract(@Body() dto: CreateMaintenanceContractDto) {
    return this.service.createMaintenanceContract(dto);
  }

  @Get('contract-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'WHOLESALE_MANAGER')
  contractTemplate() {
    return this.service.getContractTemplate();
  }

  @Put('contract-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'WHOLESALE_MANAGER')
  saveContractTemplate(@Body() dto: UpdateConfirmationTemplateDto, @CurrentUser() user: { id: string }) {
    return this.service.setContractTemplate(dto.template, user.id);
  }

  @Delete('contract-template')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'WHOLESALE_MANAGER')
  resetContractTemplate() {
    return this.service.resetContractTemplate();
  }

  /** Staff: number of shoppers waiting for each part (counts only, so inventory staff can see it too). */
  @Get('stock-alerts/summary')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'WHOLESALE_MANAGER', 'INVENTORY_MANAGER')
  stockAlertSummary() {
    return this.service.stockAlertSummary();
  }

  @Get('requests')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'WHOLESALE_MANAGER')
  list(@Query() query: any) {
    return this.service.listRequests(query);
  }

  @Get('requests/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'WHOLESALE_MANAGER')
  get(@Param('id') id: string) {
    return this.service.getRequest(id);
  }

  @Patch('requests/:id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'WHOLESALE_MANAGER')
  updateStatus(@Param('id') id: string, @Body() body: UpdateWholesaleStatusDto, @CurrentUser() user: any) {
    return this.service.updateStatus(id, body.status, body.note, user?.id);
  }

  @Post('requests/:id/notes')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'WHOLESALE_MANAGER')
  addNote(@Param('id') id: string, @Body() body: AddWholesaleNoteDto, @CurrentUser() user: any) {
    return this.service.addNote(id, body.note, user?.id);
  }

  @Post('requests/:id/quotations')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'WHOLESALE_MANAGER')
  addQuotation(@Param('id') id: string, @Body() body: AddWholesaleQuotationDto, @CurrentUser() user: any) {
    return this.service.addQuotation(id, body.amount, body.details, user?.id);
  }
}
