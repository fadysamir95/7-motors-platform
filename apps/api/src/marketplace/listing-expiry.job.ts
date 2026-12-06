import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { MarketplaceService } from './marketplace.service';

const EVERY_MS = 60 * 60_000;

/**
 * Marks published car listings past their end date as EXPIRED every hour (the public list already hides them the moment
 * the date passes, so the hour only decides when the staff page shows the new status). Off under tests and with
 * LISTING_EXPIRY_JOB=off. With several API instances the conditional claim keeps each listing to one expiry.
 */
@Injectable()
export class ListingExpiryJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ListingExpiryJob.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private marketplace: MarketplaceService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.LISTING_EXPIRY_JOB === 'off') return;
    this.timer = setInterval(() => void this.tick(), EVERY_MS);
    this.timer.unref();
    void this.tick();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const n = await this.marketplace.expireOverdue();
      if (n > 0) this.logger.log(`Expired ${n} listing(s)`);
    } catch (e) {
      this.logger.warn(`Listing expiry failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.running = false;
    }
  }
}
