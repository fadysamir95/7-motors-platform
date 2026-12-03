import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { OrdersService } from './orders.service';

const EVERY_MS = 5 * 60_000;

/**
 * Runs OrdersService.expireUnpaidOrders every five minutes. It is off under tests and when ORDER_EXPIRY_JOB=off.
 * Counters are per process: with several API instances the conditional claim in the transition keeps each order to one cancel.
 */
@Injectable()
export class OrderExpiryJob implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrderExpiryJob.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private orders: OrdersService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.ORDER_EXPIRY_JOB === 'off') return;
    this.timer = setInterval(() => void this.tick(), EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const n = await this.orders.expireUnpaidOrders();
      if (n > 0) this.logger.log(`Cancelled ${n} unpaid order(s)`);
    } catch (e) {
      this.logger.warn(`Order expiry failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.running = false;
    }
  }
}
