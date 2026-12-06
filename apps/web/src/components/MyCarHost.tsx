'use client';
import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';
import { MY_CAR_OPEN_EVENT, setMyCar, useMyCar } from '@/lib/my-car';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';

type Row = {
  id: string;
  name: string;
  parentId?: string | null;
  childCount?: number;
  yearFrom?: number | null;
  yearTo?: number | null;
  variants?: { id: string; engineType?: { name: string } | null; generation?: { startYear: number; endYear: number | null } | null }[];
};

const FIRST_YEAR = 2010;
const select = 'mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3.5 text-base text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';
const short = (name: string) => name.replace(/^Renault\s+/i, '').trim();

/** Mounted once in the layout: the header buttons ask it to open the "my car" dialog. */
export default function MyCarHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(MY_CAR_OPEN_EVENT, on);
    return () => window.removeEventListener(MY_CAR_OPEN_EVENT, on);
  }, []);
  return open ? <MyCarDialog onClose={() => setOpen(false)} /> : null;
}

function MyCarDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLocale();
  const car = useMyCar();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [modelId, setModelId] = useState(car?.modelId ?? '');
  const [variantId, setVariantId] = useState(car?.variantId ?? '');
  const [year, setYear] = useState(car?.year ? String(car.year) : '');

  useEffect(() => {
    let alive = true;
    apiGet<Row[]>('/vehicles?active=true')
      .then((d) => alive && setRows(Array.isArray(d) ? d : []))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  const all = rows ?? [];
  const plain = all.filter((m) => !m.parentId && !(m.childCount ?? 0));
  const parents = all.filter((m) => !m.parentId && (m.childCount ?? 0) > 0);
  const model = all.find((m) => m.id === modelId);
  const engines = (model?.variants ?? []).filter((v) => v.engineType);
  const engine = engines.find((v) => v.id === variantId);

  const current = new Date().getFullYear();
  const from = engine?.generation?.startYear ?? model?.yearFrom ?? FIRST_YEAR;
  const to = engine?.generation ? Math.min(engine.generation.endYear ?? current, current) : Math.min(model?.yearTo ?? current, current);
  const years = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => to - i);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!model) return;
    setMyCar({
      modelId: model.id,
      modelName: model.name,
      ...(engine ? { variantId: engine.id, engineName: engine.engineType!.name } : {}),
      ...(year ? { year: Number(year) } : {}),
    });
    onClose();
  };

  return (
    <Modal title={t('mcTitle')} onClose={onClose}>
      <form onSubmit={save} className="space-y-4 p-6">
        <p className="text-sm text-muted">{t('mcIntro')}</p>
        {failed ? (
          <p role="alert" className="text-sm font-semibold text-red-700">{t('mcLoadFailed')}</p>
        ) : (
          <>
            <div>
              <label htmlFor="mc-model" className="text-sm font-bold text-brand-ink">{t('mcModel')}</label>
              <select
                suppressHydrationWarning
                id="mc-model"
                value={modelId}
                disabled={rows === null}
                onChange={(e) => {
                  setModelId(e.target.value);
                  setVariantId('');
                  setYear('');
                }}
                className={select}
              >
                <option value="">{t('mcChooseModel')}</option>
                {plain.map((m) => <option key={m.id} value={m.id}>{short(m.name)}</option>)}
                {parents.map((p) => (
                  <optgroup key={p.id} label={short(p.name)}>
                    {all.filter((m) => m.parentId === p.id).map((m) => <option key={m.id} value={m.id}>{short(m.name)}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            {engines.length > 0 ? (
              <div>
                <label htmlFor="mc-engine" className="text-sm font-bold text-brand-ink">{t('mcEngine')}</label>
                <select suppressHydrationWarning id="mc-engine" value={variantId} onChange={(e) => { setVariantId(e.target.value); setYear(''); }} className={select}>
                  <option value="">{t('mcUnknown')}</option>
                  {engines.map((v) => <option key={v.id} value={v.id}>{v.engineType!.name}</option>)}
                </select>
              </div>
            ) : null}
            {model ? (
              <div>
                <label htmlFor="mc-year" className="text-sm font-bold text-brand-ink">{t('mcYear')}</label>
                <select suppressHydrationWarning id="mc-year" value={year} onChange={(e) => setYear(e.target.value)} className={select}>
                  <option value="">{t('mcUnknown')}</option>
                  {years.map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
            ) : null}
          </>
        )}
        <div className="flex flex-wrap gap-3 pt-2">
          <Button type="submit" disabled={!model}>{t('mcSave')}</Button>
          {car ? (
            <Button type="button" variant="secondary" onClick={() => { setMyCar(null); onClose(); }}>{t('mcClear')}</Button>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}
