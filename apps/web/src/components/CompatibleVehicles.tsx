'use client';
import { useId, useState } from 'react';
import { useLocale } from '@/components/LocaleProvider';

export type CompatLink = {
  modelId?: string;
  model?: { name: string; parent?: { name: string } | null } | null;
  years?: { year: number; variantId?: string | null; variant?: { engineType?: { name: string } | null } | null }[];
};

type Version = { key: string; label: string | null; years: string };
type Family = { name: string; versions: Version[] };

const FIRST_SHOWN = 3;

/** Collapses [2012, 2013, 2014, 2018] into "2012–2014, 2018". */
export function yearRanges(years: number[]): string {
  const sorted = [...new Set(years)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return parts.join(', ');
}

const short = (name: string) => name.replace(/^Renault\s+/i, '').trim();

/**
 * Groups a part's vehicle links by model: versions of one model (Megane 2, 3, Play, 4; Duster generations) sit under it,
 * and an engine version is listed once per engine. Nothing is dropped: every link and every saved year range shows up.
 */
export function groupCompatibility(links: CompatLink[]): Family[] {
  const families = new Map<string, Family>();
  for (const c of links) {
    if (!c.model?.name) continue;
    const familyName = short(c.model.parent?.name ?? c.model.name);
    const own = short(c.model.name);
    let label: string | null = null;
    if (c.model.parent) {
      const rest = own.toLowerCase().startsWith(familyName.toLowerCase()) ? own.slice(familyName.length).trim() : own;
      label = !rest ? own : /^\d+$/.test(rest) ? `${familyName} ${rest}` : rest;
    }
    const family = families.get(familyName) ?? { name: familyName, versions: [] };
    families.set(familyName, family);

    const rows = c.years ?? [];
    const engines = new Map<string, { name: string; years: number[] }>();
    for (const r of rows) {
      const engine = r.variantId && r.variant?.engineType?.name;
      if (!engine) continue;
      const e = engines.get(r.variantId!) ?? { name: engine, years: [] };
      engines.set(r.variantId!, e);
      e.years.push(r.year);
    }
    if (engines.size > 0) {
      for (const [id, e] of [...engines].sort((a, b) => a[1].name.localeCompare(b[1].name))) {
        family.versions.push({ key: `${own}|${id}`, label: [label ?? (c.model.parent ? own : null), e.name].filter(Boolean).join(' · ') || e.name, years: yearRanges(e.years) });
      }
      // Old year rows without an engine only show for years no engine covers (they would repeat the engines otherwise).
      const covered = new Set([...engines.values()].flatMap((e) => e.years));
      const plain = rows.filter((r) => !r.variantId && !covered.has(r.year)).map((r) => r.year);
      if (plain.length) family.versions.push({ key: `${own}|plain`, label, years: yearRanges(plain) });
    } else {
      family.versions.push({ key: own, label, years: yearRanges(rows.map((r) => r.year)) });
    }
  }
  return [...families.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const chevron = (open: boolean) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);

/**
 * The "compatible vehicles" block of a part: compact rows grouped by model, versions as small tags with their years in
 * quieter text, an accordion for models with several versions, and only the first few models until "show all".
 */
export default function CompatibleVehicles({ links }: { links: CompatLink[] }) {
  const { t } = useLocale();
  const uid = useId();
  const families = groupCompatibility(links);
  const total = families.reduce((n, f) => n + f.versions.length, 0);
  // With one or two models there is room to show everything; with more, models start folded.
  const [open, setOpen] = useState<Set<string>>(() => (families.length <= 2 ? new Set(families.map((f) => f.name)) : new Set()));
  const [showAll, setShowAll] = useState(false);
  if (families.length === 0) return null;

  const shown = showAll ? families : families.slice(0, FIRST_SHOWN);
  const toggle = (name: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (!next.delete(name)) next.add(name);
      return next;
    });

  return (
    <div className="mt-4">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-bold text-brand-ink">{t('pdCompat')}</h3>
        <span className="rounded-full bg-brand-ink/10 px-2 py-0.5 text-xs font-bold text-brand-ink" dir="ltr">{total}</span>
      </div>

      <ul className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card text-sm">
        {shown.map((f, i) => {
          const single = f.versions.length === 1 && !f.versions[0].label;
          const isOpen = open.has(f.name);
          const panel = `${uid}-${i}`;
          if (single) {
            return (
              <li key={f.name} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-3 py-2">
                <span className="font-bold text-brand-ink" dir="ltr">{f.name}</span>
                {f.versions[0].years ? <span className="text-xs font-semibold text-muted" dir="ltr">{f.versions[0].years}</span> : null}
              </li>
            );
          }
          return (
            <li key={f.name}>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panel}
                onClick={() => toggle(f.name)}
                className="flex w-full items-center gap-2 px-3 py-2 text-start transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
              >
                <span className="font-bold text-brand-ink" dir="ltr">{f.name}</span>
                <span className="text-xs font-semibold text-muted">{t('pdVersions').replace('{n}', String(f.versions.length))}</span>
                <span className="ms-auto">{chevron(isOpen)}</span>
              </button>
              <div id={panel} hidden={!isOpen}>
                <ul className="flex flex-wrap gap-1.5 px-3 pb-2.5">
                  {f.versions.map((v) => (
                    <li key={v.key} className="inline-flex items-baseline gap-1.5 rounded-md bg-slate-100 px-2 py-1 text-xs" dir="ltr">
                      <span className="font-bold text-brand-ink">{v.label ?? f.name}</span>
                      {v.years && !(v.label ?? '').includes(v.years.replace(/–/g, '-')) ? <span className="font-medium text-muted">{v.years}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          );
        })}
      </ul>

      {families.length > FIRST_SHOWN ? (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-2 text-sm font-bold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink"
        >
          {showAll ? t('pdShowFewer') : t('pdShowAllVehicles').replace('{n}', String(families.length))}
        </button>
      ) : null}
    </div>
  );
}
