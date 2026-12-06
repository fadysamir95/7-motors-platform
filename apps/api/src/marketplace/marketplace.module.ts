import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { MarketplaceService } from './marketplace.service';
import { MarketplaceController } from './marketplace.controller';
import { ListingExpiryJob } from './listing-expiry.job';

@Module({
  imports: [PrismaModule, NotificationsModule],
  controllers: [MarketplaceController],
  providers: [MarketplaceService, ListingExpiryJob],
  exports: [MarketplaceService],
})
export class MarketplaceModule {}
