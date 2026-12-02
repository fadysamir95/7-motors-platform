'use client';
import { useLocale } from '@/components/LocaleProvider';
import type { TranslationKey } from '@/lib/i18n';

/** Structured placeholder for a legal page. The real text replaces the placeholder paragraphs later; no policy is claimed here. */
export default function LegalPage({ title, sections }: { title: TranslationKey; sections: TranslationKey[] }) {
  const { t } = useLocale();
  return (
    <main className="container-xl max-w-3xl py-12">
      <h1 className="text-3xl font-bold text-brand-ink">{t(title)}</h1>
      <p className="mt-2 text-sm text-muted">{t('legalUpdated')}</p>
      <div className="mt-8 space-y-8">
        {sections.map((s, i) => (
          <section key={s} aria-labelledby={`legal-${i}`}>
            <h2 id={`legal-${i}`} className="text-xl font-bold text-brand-ink">{i + 1}. {t(s)}</h2>
            <p className="mt-2 leading-relaxed text-muted">{t('legalPlaceholder')}</p>
          </section>
        ))}
      </div>
    </main>
  );
}
