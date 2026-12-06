import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import { ReportsService } from './reports.service';
import { StatsService } from './stats.service';
import { AdminSearchService } from './admin-search.service';
import { AdminSearchQueryDto } from './dto/admin-search-query.dto';
import { StatsQueryDto } from './dto/stats-query.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ReportsQueryDto } from './dto/reports-query.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('dashboard')
export class DashboardController {
  constructor(private service: DashboardService, private reports: ReportsService, private stats: StatsService, private adminSearch: AdminSearchService) {}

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

  /** One search box for the staff area: orders, bookings, customers and parts, each only for the roles that may see it (the rest are null). */
  @Get('search')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER', 'INVENTORY_MANAGER', 'ORDER_MANAGER', 'MARKETPLACE_MODERATOR', 'WHOLESALE_MANAGER')
  searchAll(@CurrentUser() user: { roles: string[] }, @Query() q: AdminSearchQueryDto) {
    return this.adminSearch.search(user.roles, q.q);
  }

  /** Sales figures for a period (revenue, orders, best sellers, parts that did not sell): order and admin staff only. */
  @Get('reports')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER')
  report(@Query() query: ReportsQueryDto) {
    return this.reports.report(query.from, query.to);
  }
}
