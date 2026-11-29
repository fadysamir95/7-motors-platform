'use client';
import Link from 'next/link';
import { useState } from 'react';
import { addToCart } from '@/lib/cart';
import { showToast } from '@/lib/toast';
import { useLocale } from '@/components/LocaleProvider';
import PartDetails from '@/components/PartDetails';
import RelatedParts from '@/components/RelatedParts';
import type { PublicPart } from '@/lib/server-api';
import { ArrowIcon } from '@/components/ui/Icons';
import { partName } from '@/lib/part-name';

/** The interactive part of a part's page: the shared details with add to cart. The server renders it too, so the content is in the HTML. */
export default function PartPageClient({ part }: { part: PublicPart }) {
  const { t, locale } = useLocale();
  const [state, setState] = useState<'idle' | 'adding' | 'added'>('idle');

  const name = partName(part.translations, part.sku);
  const categories = part.category?.translations;
  const category = categories?.find((x) => x.locale === locale)?.name ?? categories?.[0]?.name ?? null;

  const add = async (quantity: number) => {
    if (state === 'adding') return;
    setState('adding');
    try {
      await addToCart(part.id, quantity);
      setState('added');
      showToast({ message: t('cartAddedToast').replace('{name}', name), href: '/cart', actionLabel: t('partsViewCart') });
      window.setTimeout(() => setState('idle'), 2500);
    } catch {
      setState('idle');
      showToast({ message: t('partsAddFailed'), tone: 'error' });
    }
  };

  return (
    <div className="container-xl py-6 md:py-10">
      <Link href="/vehicles" className="inline-flex items-center gap-2 text-sm font-bold text-brand-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-brand-ink">
        <ArrowIcon width={14} height={14} className="rtl:rotate-0 ltr:rotate-180" />
        {t('ptBack')}
      </Link>
      <article className="mt-4 overflow-hidden rounded-3xl border border-border bg-background shadow-sm">
        <PartDetails product={part} category={category} adding={state === 'adding'} added={state === 'added'} onAdd={(q) => void add(q)} titleId="part-title" titleAs="h1" />
      </article>
      <RelatedParts ids={[part.id]} />
    </div>
  );
}
