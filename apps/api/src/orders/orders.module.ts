import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CustomersModule } from '../customers/customers.module';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controller';
import { OrderExpiryJob } from './order-expiry.job';

@Module({
  imports: [PrismaModule, NotificationsModule, CustomersModule],
  controllers: [OrdersController],
  providers: [OrdersService, OrderExpiryJob],
  exports: [OrdersService],
})
export class OrdersModule {}
