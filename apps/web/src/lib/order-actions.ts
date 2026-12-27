'use client';
import { useRef, useState } from 'react';
import { apiPatch } from '@/lib/api';

export type OrderAction = 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | 'RETURNED';
export type OrderActionResult = 'done' | 'conflict' | 'failed';

/**
 * Runs one staff action on an order (ship, cancel, return). Nothing is shown as done before the API has answered, a second
 * click while a request is running is ignored, and a 409 (the order was already moved by someone else, or by an earlier
 * click) is reported separately so the screen can refresh instead of pretending it worked.
 */
export function useOrderActions() {
  const running = useRef(new Set<string>());
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (id: string, action: OrderAction): Promise<OrderActionResult | null> => {
    if (running.current.has(id)) return null;
    running.current.add(id);
    setBusy(id);
    try {
      await apiPatch(`/orders/${id}/status`, { status: action });
      return 'done';
    } catch (e) {
      return e instanceof Error && e.message.includes('"statusCode":409') ? 'conflict' : 'failed';
    } finally {
      running.current.delete(id);
      setBusy(null);
    }
  };

  return { run, busy };
}
