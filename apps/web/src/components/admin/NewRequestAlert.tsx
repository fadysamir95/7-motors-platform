'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { alertHref, newAudioContext, playSound, REQUEST_KINDS, requestKind, soundLength, type RequestKind } from '@/lib/request-alerts';
import { useLocale } from '@/components/LocaleProvider';
import { Button } from '@/components/ui/Button';

/** Everything up to this time has been acknowledged on this device. */
const SEEN_KEY = 'requestAlertSeen';
/** Single alerts opened since then, so opening one leaves the others on screen. */
const OPENED_KEY = 'requestAlertOpened';
const POLL_MS = 15_000;
const REPEAT_MS = 4_000;

type Alert = { id: string; type: string; body: string; createdAt: string; data?: { kind?: string; orderId?: string; bookingRef?: string; listingId?: string; requestId?: string } | null };
type Pending = Alert & { kind: RequestKind };

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not saved: the alert would show again after a reload, which is the safe direction.
  }
}

const openedIds = (): string[] => {
  try {
    const list: unknown = JSON.parse(read(OPENED_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

/**
 * A centered alert for every new customer request the signed-in person handles. It stays on screen, and sounds every few
 * seconds, until the person presses a button; each kind of request has its own sound. "Seen" is kept in this browser (the
 * notification's read flag is shared by all staff, so it cannot say who looked). The first visit on a device only starts
 * counting from now, so old requests do not raise an alarm.
 */
export default function NewRequestAlert({ roles }: { roles: string[] }) {
  const { t, locale } = useLocale();
  const router = useRouter();
  const [pending, setPending] = useState<Pending[]>([]);
  const [muted, setMuted] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const roleKey = roles.join(',');

  useEffect(() => {
    let alive = true;
    if (!read(SEEN_KEY)) write(SEEN_KEY, new Date().toISOString());
    const mine = roleKey.split(',');
    let announced = '';
    const poll = () => {
      apiGet<Alert[]>('/notifications')
        .then((list) => {
          if (!alive || !Array.isArray(list)) return;
          const seen = new Date(read(SEEN_KEY) ?? new Date().toISOString()).getTime();
          const opened = new Set(openedIds());
          const fresh = list
            .flatMap((n): Pending[] => {
              const kind = requestKind(n);
              if (!kind || opened.has(n.id) || new Date(n.createdAt).getTime() <= seen) return [];
              return REQUEST_KINDS[kind].roles.some((r) => mine.includes(r)) ? [{ ...n, kind }] : [];
            })
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          setPending((prev) => (prev.map((n) => n.id).join() === fresh.map((n) => n.id).join() ? prev : fresh));
          // Something new arrived: the bell and the notifications page catch up now, not at their next turn.
          const newest = fresh[0]?.id;
          if (newest && newest !== announced) {
            announced = newest;
            window.dispatchEvent(new Event('notifications:changed'));
          }
        })
        .catch(() => undefined);
    };
    poll();
    const timer = window.setInterval(poll, POLL_MS);
    const onStorage = (e: StorageEvent) => { if (e.key === SEEN_KEY || e.key === OPENED_KEY) poll(); };
    window.addEventListener('storage', onStorage);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('storage', onStorage);
    };
  }, [roleKey]);

  // The sounds of the kinds now waiting, one after the other, repeated while the alert is open. Browsers allow audio
  // only after a click or key press.
  const kinds = [...new Set(pending.map((n) => n.kind))].join();
  useEffect(() => {
    if (!kinds) return;
    const list = kinds.split(',') as RequestKind[];
    const total = list.reduce((sum, k) => sum + soundLength(k) + 0.5, 0);
    const ring = () => {
      try {
        const ctx = (ctxRef.current ??= newAudioContext());
        if (!ctx) return;
        if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
        setMuted(ctx.state !== 'running');
        if (ctx.state !== 'running') return;
        list.reduce((delay, k) => {
          playSound(ctx, k, delay);
          return delay + soundLength(k) + 0.5;
        }, 0);
      } catch {
        setMuted(true);
      }
    };
    // The first click or key press unlocks audio: ring as soon as it does, not at the next repeat.
    const unlock = () => void ctxRef.current?.resume().then(ring).catch(() => undefined);
    ring();
    const timer = window.setInterval(ring, Math.max(REPEAT_MS, total * 1000 + 1500));
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [kinds]);

  const dismissAll = () => {
    write(SEEN_KEY, pending[0]?.createdAt ?? new Date().toISOString()); // newest first
    write(OPENED_KEY, '[]');
    setPending([]);
  };

  const open = (n: Pending) => {
    write(OPENED_KEY, JSON.stringify([...openedIds(), n.id].slice(-200)));
    setPending((list) => list.filter((x) => x.id !== n.id));
    router.push(alertHref(n) ?? REQUEST_KINDS[n.kind].href);
  };

  if (!pending.length) return null;
  return (
    <div className="no-print fixed inset-0 z-[70] grid place-items-center bg-brand-ink/60 p-4 backdrop-blur-[2px]" role="alertdialog" aria-modal="true" aria-labelledby="nra-title">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <h2 id="nra-title" className="text-xl font-extrabold text-brand-ink">{t('noaTitle')}</h2>
        <p className="mt-1 text-sm text-muted">{pending.length === 1 ? t('noaOne') : t('noaMany').replace('{n}', String(pending.length))}</p>
        <ul className="mt-4 max-h-72 space-y-2 overflow-y-auto">
          {pending.slice(0, 20).map((n) => (
            <li key={n.id} className="flex items-center gap-3 rounded-xl bg-brand-ink/5 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold text-brand-ink">{t(REQUEST_KINDS[n.kind].label)}</span>
                <span className="block truncate text-sm text-brand-ink/80"><bdi>{n.body}</bdi></span>
                <span className="block text-xs text-muted">{formatDateTime(n.createdAt, locale)}</span>
              </span>
              <Button size="sm" onClick={() => open(n)}>{t('ntfOpen')}</Button>
            </li>
          ))}
        </ul>
        {muted ? <p className="mt-3 text-xs text-muted">{t('noaSoundOff')}</p> : null}
        <div className="mt-5 flex justify-end">
          <Button variant="outline" onClick={dismissAll} autoFocus>{t('noaDismiss')}</Button>
        </div>
      </div>
    </div>
  );
}
