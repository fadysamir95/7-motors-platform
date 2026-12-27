'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { useLocale } from '@/components/LocaleProvider';
import { Button } from '@/components/ui/Button';

const SEEN_KEY = 'orderAlertSeen';
const POLL_MS = 15_000;
const BEEP_EVERY_MS = 4_000;
export const ORDER_ALERT_ROLES = ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER'];

type Alert = { id: string; type: string; title: string; body: string; createdAt: string };

function readSeen(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

function writeSeen(iso: string) {
  try {
    localStorage.setItem(SEEN_KEY, iso);
  } catch {
    // Not saved: the alert would show again after a reload, which is the safe direction.
  }
}

/**
 * A centered alert for new orders. It stays on screen, and beeps every few seconds, until the person presses a button.
 * "Seen" is kept in this browser (the notification's read flag is shared by all staff, so it cannot say who looked).
 * The first visit on a device only starts counting from now, so old orders do not raise an alarm.
 */
export default function NewOrderAlert() {
  const { t } = useLocale();
  const router = useRouter();
  const [pending, setPending] = useState<Alert[]>([]);
  const [muted, setMuted] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);

  // Polling: every new "order created" notification newer than what this browser has acknowledged.
  useEffect(() => {
    let alive = true;
    if (!readSeen()) writeSeen(new Date().toISOString());
    const poll = () => {
      apiGet<Alert[]>('/notifications')
        .then((list) => {
          if (!alive || !Array.isArray(list)) return;
          const seen = readSeen() ?? new Date().toISOString();
          const fresh = list
            .filter((n) => n.type === 'ORDER_CREATED' && new Date(n.createdAt).getTime() > new Date(seen).getTime())
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          setPending((prev) => (prev.length === fresh.length && prev[0]?.id === fresh[0]?.id ? prev : fresh));
        })
        .catch(() => undefined);
    };
    poll();
    const timer = window.setInterval(poll, POLL_MS);
    const onStorage = (e: StorageEvent) => { if (e.key === SEEN_KEY) poll(); };
    window.addEventListener('storage', onStorage);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Sound: two short tones, repeated while the alert is open. Browsers allow audio only after a click or key press.
  const open = pending.length > 0;
  useEffect(() => {
    if (!open) return;
    const beep = () => {
      try {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        const ctx = (ctxRef.current ??= new Ctor());
        if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
        setMuted(ctx.state !== 'running');
        if (ctx.state !== 'running') return;
        [880, 1175].forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const start = ctx.currentTime + i * 0.22;
          osc.type = 'sine';
          osc.frequency.value = freq;
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.35, start + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
          osc.connect(gain).connect(ctx.destination);
          osc.start(start);
          osc.stop(start + 0.22);
        });
      } catch {
        setMuted(true);
      }
    };
    beep();
    const timer = window.setInterval(beep, BEEP_EVERY_MS);
    const unlock = () => beep();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [open]);

  const acknowledge = useCallback(
    (goToOrders: boolean) => {
      const newest = pending.reduce((max, n) => (new Date(n.createdAt) > new Date(max) ? n.createdAt : max), pending[0]?.createdAt ?? new Date().toISOString());
      writeSeen(newest);
      setPending([]);
      if (goToOrders) router.push('/admin/orders');
    },
    [pending, router],
  );

  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-[70] grid place-items-center bg-brand-ink/60 p-4 backdrop-blur-[2px]" role="alertdialog" aria-modal="true" aria-labelledby="noa-title">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <h2 id="noa-title" className="text-xl font-extrabold text-brand-ink">{t('noaTitle')}</h2>
        <p className="mt-1 text-sm text-muted">{pending.length === 1 ? t('noaOne') : t('noaMany').replace('{n}', String(pending.length))}</p>
        <ul className="mt-4 max-h-56 space-y-2 overflow-y-auto">
          {pending.slice(0, 10).map((n) => (
            <li key={n.id} className="rounded-xl bg-brand-ink/5 px-3 py-2 text-sm font-bold text-brand-ink" dir="ltr">
              <bdi>{n.body}</bdi>
            </li>
          ))}
        </ul>
        {muted ? <p className="mt-3 text-xs text-muted">{t('noaSoundOff')}</p> : null}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => acknowledge(false)}>{t('noaDismiss')}</Button>
          <Button onClick={() => acknowledge(true)} autoFocus>{t('noaOpen')}</Button>
        </div>
      </div>
    </div>
  );
}
