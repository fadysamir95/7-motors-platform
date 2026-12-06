'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale } from '@/components/LocaleProvider';
import { ArrowIcon } from '@/components/ui/Icons';

/** A white dashboard card: a title row (icon, title, optional "view all" link) and the content. */
export function DashCard({ title, icon, href, linkLabel, aside, className = '', children }: {
  title: string; icon?: React.ReactNode; href?: string; linkLabel?: string; aside?: React.ReactNode; className?: string; children: React.ReactNode;
}) {
  return (
    <section className={`flex min-w-0 flex-col rounded-2xl border border-border bg-card p-4 shadow-[0_1px_2px_rgb(0_0_0/0.04)] md:p-5 ${className}`}>
      <header className="flex items-center justify-between gap-3">
        <h3 className="flex min-w-0 items-center gap-2 text-base font-extrabold text-brand-ink">
          {icon ? <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-lime/25 text-brand-ink" aria-hidden="true">{icon}</span> : null}
          <span className="truncate">{title}</span>
        </h3>
        {aside}
        {href && linkLabel ? (
          <Link href={href} className="inline-flex shrink-0 items-center gap-1 text-sm font-bold text-brand-ink/70 transition hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink">
            {linkLabel}
            <ArrowIcon width={14} height={14} />
          </Link>
        ) : null}
      </header>
      <div className="mt-4 flex-1">{children}</div>
    </section>
  );
}

/** A compact empty state: an icon, what is missing and what will appear here. Keeps the card the size of a real one. */
export function EmptyNote({ icon, title, hint, minHeight = 'min-h-40' }: { icon: React.ReactNode; title: string; hint?: string; minHeight?: string }) {
  return (
    <div className={`flex ${minHeight} flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border px-4 py-6 text-center`}>
      <span className="grid h-10 w-10 place-items-center rounded-full bg-brand-ink/5 text-brand-ink/50" aria-hidden="true">{icon}</span>
      <p className="text-sm font-bold text-brand-ink">{title}</p>
      {hint ? <p className="max-w-xs text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function ErrorNote({ message, retryLabel, onRetry }: { message: string; retryLabel: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex min-h-32 flex-col items-center justify-center gap-3 rounded-xl bg-red-50 p-4 text-center">
      <p className="text-sm font-semibold text-red-800">{message}</p>
      <button type="button" onClick={onRetry} className="h-9 rounded-lg bg-brand-lime px-4 text-sm font-extrabold text-brand-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">{retryLabel}</button>
    </div>
  );
}

/** Up or down against the period right before; a gray note when there is nothing to compare with. */
export function ChangeBadge({ pct }: { pct: number | null | undefined }) {
  const { t } = useLocale();
  if (pct === null || pct === undefined) return <span className="text-xs font-semibold text-muted">{t('rpNoCompare')}</span>;
  const up = pct >= 0;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-extrabold ${up ? 'text-green-700' : 'text-red-700'}`} dir="ltr">
      <span aria-hidden="true">{up ? '▲' : '▼'}</span>
      {up ? '+' : '-'}{Math.abs(pct).toLocaleString('en', { maximumFractionDigits: 1 })}%
    </span>
  );
}

/** The width of an element, kept up to date, so SVG charts can be drawn at the real size. */
export function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** "10 minutes ago" in the page language. */
export function timeAgo(iso: string, locale: 'ar' | 'en'): string {
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en', { numeric: 'auto' });
  const abs = Math.abs(seconds);
  if (abs < 60) return rtf.format(Math.round(seconds / 1) || 0, 'second');
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
  if (abs < 86_400) return rtf.format(Math.round(seconds / 3600), 'hour');
  if (abs < 86_400 * 30) return rtf.format(Math.round(seconds / 86_400), 'day');
  return rtf.format(Math.round(seconds / (86_400 * 30)), 'month');
}
