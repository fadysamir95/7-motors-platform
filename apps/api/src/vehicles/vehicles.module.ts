import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { VehiclesService } from './vehicles.service';
import { VehiclesController } from './vehicles.controller';
import { UploadsController } from './uploads.controller';

@Module({
  imports: [PrismaModule],
  controllers: [VehiclesController, UploadsController],
  providers: [VehiclesService],
  exports: [VehiclesService],
})
export class VehiclesModule {}
