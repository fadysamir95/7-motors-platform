import { NotificationsService } from './notifications.service';

describe('NotificationsService.notifyStaff', () => {
  it('saves a broadcast (no user)', async () => {
    const create = jest.fn().mockResolvedValue({});
    const service = new NotificationsService({ notification: { create } } as never);
    await service.notifyStaff({ type: 'ORDER_CREATED', title: 'New order', body: 'ORD-1', data: { orderId: 'x' } });
    expect(create).toHaveBeenCalledWith({ data: { type: 'ORDER_CREATED', title: 'New order', body: 'ORD-1', data: { orderId: 'x' }, userId: null } });
  });

  // The order or booking has already been saved: an alert that cannot be written must not turn that into an error.
  it('swallows a failure instead of throwing', async () => {
    const create = jest.fn().mockRejectedValue(new Error('database is down'));
    const service = new NotificationsService({ notification: { create } } as never);
    await expect(service.notifyStaff({ type: 'LOW_STOCK', title: 'Low stock', body: 'X' })).resolves.toBeUndefined();
  });
});
