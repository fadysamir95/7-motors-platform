import { OrderExpiryJob } from './order-expiry.job';
import { OrdersService } from './orders.service';

/** Cancelling unpaid orders automatically must be asked for: nothing runs on a default setup. */
describe('order expiry job switch', () => {
  const env = { ...process.env };
  const expireUnpaidOrders = jest.fn().mockResolvedValue(0);

  beforeEach(() => {
    jest.useFakeTimers();
    expireUnpaidOrders.mockClear();
    process.env.NODE_ENV = 'development';
  });
  afterEach(() => {
    jest.useRealTimers();
    process.env = { ...env };
  });

  const runFor10Minutes = async (setting?: string) => {
    if (setting === undefined) delete process.env.ORDER_EXPIRY_JOB;
    else process.env.ORDER_EXPIRY_JOB = setting;
    const job = new OrderExpiryJob({ expireUnpaidOrders } as unknown as OrdersService);
    job.onModuleInit();
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    job.onModuleDestroy();
  };

  it.each([undefined, '', 'off', 'true'])('does not run when the setting is %p', async (setting) => {
    await runFor10Minutes(setting);
    expect(expireUnpaidOrders).not.toHaveBeenCalled();
  });

  it('runs when turned on', async () => {
    await runFor10Minutes('on');
    expect(expireUnpaidOrders).toHaveBeenCalledTimes(2);
  });
});
