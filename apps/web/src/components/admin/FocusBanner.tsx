'use client';
import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useLocale } from '@/components/LocaleProvider';

/** The item a notification pointed at (`?focus=`), or ''. Needs a Suspense boundary, like any use of the address. */
export const useFocus = () => useSearchParams().get('focus') ?? '';

/** The marks of the pointed-at item, for a card and for a table row. */
export const FOCUS_CARD = 'ntf-focus !border-brand-lime-dark !bg-brand-lime/15 ring-2 ring-brand-lime-dark';
export const FOCUS_ROW = 'ntf-focus !bg-brand-lime/20 [&>td:first-child]:border-s-4 [&>td:first-child]:border-brand-lime-dark';

/** Brings the marked item into view once it is on screen, and offers to remove the mark. */
export default function FocusBanner({ ready, missing }: { ready: boolean; missing?: boolean }) {
  const { t } = useLocale();
  const pathname = usePathname();
  const focus = useFocus();
  useEffect(() => {
    if (!ready || missing) return;
    const frame = requestAnimationFrame(() => {
      // A table and its phone cards are both in the page; only the one on screen has a size.
      const marked = [...document.querySelectorAll<HTMLElement>('.ntf-focus')].find((e) => e.offsetParent);
      marked?.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, missing, focus]);
  return (
    <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-lime-dark bg-brand-lime/15 px-4 py-3">
      <p className="text-sm font-bold text-brand-ink">{t(missing ? 'ntfFocusGone' : 'ntfFocus')}</p>
      <Link href={pathname} className="rounded-lg bg-brand-ink px-3 py-2 text-sm font-bold text-brand-bone hover:bg-brand-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">{t('ntfShowAll')}</Link>
    </div>
  );
}
