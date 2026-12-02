import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CheckoutDto } from './dto/checkout.dto';

const valid = { paymentMethod: 'CASH', fulfillmentMethod: 'PICKUP', guestName: 'Ahmed', guestPhone: '+20 10 1234 5678', idempotencyKey: '3f1c2b4e-9d3a-4a37-8e0b-2f5d1a6c7b90', expectedSubtotal: '1250.50' };
const check = (over: Record<string, unknown>) => {
  const dto = plainToInstance(CheckoutDto, { ...valid, ...over });
  return { dto, fields: validateSync(dto).map((e) => e.property) };
};

describe('CheckoutDto', () => {
  it('accepts a complete order and normalises what it should', () => {
    const { dto, fields } = check({ guestName: '  Ahmed  ', notes: '  ring twice  ' });
    expect(fields).toEqual([]);
    expect(dto.guestName).toBe('Ahmed');
    expect(dto.guestPhone).toBe('01012345678');
    expect(dto.notes).toBe('ring twice');
  });
  it('requires an address only for a delivery', () => {
    expect(check({}).fields).toEqual([]);
    expect(check({ fulfillmentMethod: 'DELIVERY' }).fields).toEqual(['deliveryAddress']);
    expect(check({ fulfillmentMethod: 'DELIVERY', deliveryAddress: '   ' }).fields).toEqual(['deliveryAddress']);
    expect(check({ fulfillmentMethod: 'DELIVERY', deliveryAddress: '12 Tahrir St' }).fields).toEqual([]);
  });
  it.each([
    ['guestName', ''], ['guestName', '   '], ['guestName', 'x'.repeat(81)],
    ['guestPhone', 'abc'], ['guestPhone', '0223456789'], ['guestPhone', undefined],
    ['idempotencyKey', 'not-a-uuid'], ['expectedSubtotal', '12.345'], ['expectedSubtotal', '-5'], ['expectedSubtotal', '1e3'], ['paymentMethod', 'BITCOIN'],
  ])('refuses %s = %p', (field, value) => expect(check({ [field]: value }).fields).toContain(field));
});
