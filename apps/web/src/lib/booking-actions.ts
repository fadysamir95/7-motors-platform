'use client';
import { useRef, useState } from 'react';
import { apiPatch, apiPost } from '@/lib/api';

export type BookingAction = 'complete' | 'confirm' | 'cancel';
export type ActionResult = { id: string; status: string; completedAt?: string | null; completedBy?: string | null };
export type ActionFailure = 'conflict' | 'failed';

/**
 * Runs one staff action on a booking. The screen changes only after the API has confirmed (nothing is shown as
 * done before that), a second click while a request is running is ignored, and a failure leaves the booking as it
 * was and reports why so the screen can offer a retry.
 */
export function useBookingActions() {
  const running = useRef(new Set<string>());
  const [busy, setBusy] = useState<string | null>(null);
  const [failures, setFailures] = useState<Record<string, ActionFailure>>({});

  const run = async (id: string, action: BookingAction): Promise<ActionResult | ActionFailure | null> => {
    if (running.current.has(id)) return null; // a request for this booking is already running
    running.current.add(id);
    setBusy(id);
    setFailures((f) => withoutKey(f, id));
    try {
      if (action === 'complete') return await apiPost<ActionResult>(`/bookings/${id}/complete`, {});
      return await apiPatch<ActionResult>(`/bookings/${id}/status`, { status: action === 'confirm' ? 'CONFIRMED' : 'CANCELLED' });
    } catch (e) {
      // The API answers 409 when the booking is not in a state that can make this move (already done, cancelled...).
      const conflict = e instanceof Error && e.message.includes('"statusCode":409');
      setFailures((f) => ({ ...f, [id]: conflict ? 'conflict' : 'failed' }));
      return conflict ? 'conflict' : 'failed';
    } finally {
      running.current.delete(id);
      setBusy(null);
    }
  };

  const clearFailure = (id: string) =>
    setFailures((f) => withoutKey(f, id));

  return { run, busy, failures, clearFailure };
}

function withoutKey(map: Record<string, ActionFailure>, id: string) {
  const next = { ...map };
  delete next[id];
  return next;
}
