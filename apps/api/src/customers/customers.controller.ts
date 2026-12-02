import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CustomersAdminService } from './customers-admin.service';
import { CustomerHistoryDto, ListCustomersDto, SearchCustomersDto } from './dto/customers-admin.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

/** Staff look up customers by name or phone and read their orders and bookings. Personal data: staff roles only. */
@Controller('customers')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER', 'SERVICE_MANAGER')
export class CustomersController {
  constructor(private service: CustomersAdminService) {}

  @Get()
  list(@Query() q: ListCustomersDto) {
    return this.service.list(q.q, q.page ?? 1, q.limit ?? 20);
  }

  @Get('search')
  search(@Query() q: SearchCustomersDto) {
    return this.service.search(q.q);
  }

  @Get('history')
  history(@Query() q: CustomerHistoryDto, @CurrentUser() user: { roles: string[] }) {
    return this.service.history(q.key, user.roles);
  }
}
