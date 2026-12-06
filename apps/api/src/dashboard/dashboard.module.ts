import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { DashboardService } from './dashboard.service';
import { DashboardController } from './dashboard.controller';
import { ReportsService } from './reports.service';
import { StatsService } from './stats.service';
import { AdminSearchService } from './admin-search.service';
import { CustomersModule } from '../customers/customers.module';

@Module({
  imports: [PrismaModule, CustomersModule],
  controllers: [DashboardController],
  providers: [DashboardService, ReportsService, StatsService, AdminSearchService],
})
export class DashboardModule {}
