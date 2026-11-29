'use client';
import { useEffect, useRef, useState } from 'react';
import { apiGet } from '@/lib/api';
import { useLocale } from '@/components/LocaleProvider';
import PartDetails, { type PartProduct } from '@/components/PartDetails';
import { CloseIcon } from '@/components/ui/Icons';

export type { PartProduct };

/**
 * The details pop-up for one part (the body is shared with the part's own page, /parts/[id]).
 * Mount it only while it should be open.
 */
export default function PartDetailsDialog({
  product,
  adding,
  added,
  onAdd,
  onClose,
}: {
  product: PartProduct;
  adding: boolean;
  added: boolean;
  onAdd: (quantity: number) => void;
  onClose: () => void;
}) {
  const { t, locale } = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [category, setCategory] = useState<string | null>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (d && !d.open) d.showModal();
  }, []);

  // The list endpoint has no category, the single-product endpoint does.
  useEffect(() => {
    let alive = true;
    apiGet(`/products/${product.id}`)
      .then((full) => {
        const tr = full?.category?.translations as { locale: string; name: string }[] | undefined;
        if (alive) setCategory(tr?.find((x) => x.locale === locale)?.name ?? tr?.[0]?.name ?? null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [product.id, locale]);

  const close = () => dialogRef.current?.close();

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) close();
      }}
      aria-labelledby="pd-title"
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-1.5rem)] max-w-3xl overflow-y-auto rounded-3xl bg-background p-0 text-foreground shadow-[0_30px_80px_-20px_rgb(0_0_0/0.6)] backdrop:bg-brand-ink/70 backdrop:backdrop-blur-sm"
    >
      <PartDetails
        product={product}
        category={category}
        adding={adding}
        added={added}
        onAdd={onAdd}
        titleId="pd-title"
        pageHref={`/parts/${product.id}`}
        onPageLink={close}
        closeButton={
          <button
            type="button"
            onClick={close}
            aria-label={t('prClose')}
            className="absolute end-3 top-3 z-10 grid h-10 w-10 place-items-center rounded-full bg-brand-bone/90 text-brand-ink shadow transition hover:bg-brand-bone focus-visible:outline-2 focus-visible:outline-brand-ink"
          >
            <CloseIcon width={18} height={18} />
          </button>
        }
      />
    </dialog>
  );
}
