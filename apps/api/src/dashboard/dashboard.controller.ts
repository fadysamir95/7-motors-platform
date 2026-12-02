import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { ReportsService } from './reports.service';
import { StatsService } from './stats.service';
import { StatsQueryDto } from './dto/stats-query.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ReportsQueryDto } from './dto/reports-query.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('dashboard')
export class DashboardController {
  constructor(private service: DashboardService, private reports: ReportsService, private stats: StatsService) {}

  @Get('overview')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER', 'INVENTORY_MANAGER', 'ORDER_MANAGER', 'MARKETPLACE_MODERATOR', 'WHOLESALE_MANAGER')
  overview() {
    return this.service.overview();
  }

  /** The dashboard statistics for a period. Each section (sales, bookings, stock) is filled only for the roles that may see it. */
  @Get('stats')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER', 'INVENTORY_MANAGER', 'ORDER_MANAGER', 'MARKETPLACE_MODERATOR', 'WHOLESALE_MANAGER')
  statsFor(@CurrentUser() user: { roles: string[] }, @Query() q: StatsQueryDto) {
    return this.stats.stats(user.roles, q.preset, q.from, q.to, q.bucket);
  }

  /** Sales figures for a period (revenue, orders, best sellers, parts that did not sell): order and admin staff only. */
  @Get('reports')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER')
  report(@Query() query: ReportsQueryDto) {
    return this.reports.report(query.from, query.to);
  }
}
