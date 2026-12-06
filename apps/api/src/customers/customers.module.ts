import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CustomersService } from './customers.service';
import { CustomersAdminService } from './customers-admin.service';
import { CustomersController } from './customers.controller';

@Module({
  imports: [PrismaModule],
  controllers: [CustomersController],
  providers: [CustomersService, CustomersAdminService],
  exports: [CustomersService, CustomersAdminService],
})
export class CustomersModule {}
