import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CatalogService } from './catalog.service';
import { CatalogController } from './catalog.controller';
import { BrandedImageService } from './branded/branded-image.service';

@Module({
  imports: [PrismaModule],
  controllers: [CatalogController],
  providers: [CatalogService, BrandedImageService],
  exports: [CatalogService],
})
export class CatalogModule {}
