'use client';
import { useState } from 'react';
import { apiPatch, apiPost } from '@/lib/api';
import { showToast } from '@/lib/toast';
import { useAdminList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import VehicleImage from '@/components/VehicleImage';
import { Button } from '@/components/ui/Button';
import { ListState, PageHeader } from '@/components/admin/kit';

type Model = { id: string; slug: string; name: string; isActive: boolean };

const field = 'mt-1.5 h-12 w-full rounded-xl border bg-card px-4 text-base text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';

/** "Renault Megane 4" -> "megane-4": a starting point for the short name that staff can edit. */
const suggestSlug = (name: string) =>
  name.toLowerCase().replace(/^renault\s+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export default function AdminVehiclesPage() {
  const { t } = useLocale();
  const list = useAdminList<Model>('/vehicles', {});
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const close = () => {
    setAdding(false);
    setName('');
    setSlug('');
    setSlugEdited(false);
    setProblem(null);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setProblem(null);
    try {
      await apiPost('/vehicles', { name: name.trim(), slug: slug.trim() });
      showToast({ message: t('admVehicleSaved') });
      close();
      list.reload();
    } catch (err) {
      const conflict = err instanceof Error && /"statusCode":409/.test(err.message);
      setProblem(conflict ? t('admVehicleTaken') : t('admVehicleInvalid'));
      setSaving(false);
    }
  };

  const toggle = async (m: Model) => {
    if (busy) return;
    setBusy(m.id);
    list.update(m.id, { isActive: !m.isActive });
    try {
      await apiPatch(`/vehicles/${m.id}`, { name: m.name, slug: m.slug, isActive: !m.isActive });
      showToast({ message: t('admStatusChanged') });
    } catch {
      list.update(m.id, { isActive: m.isActive });
      showToast({ message: t('admStatusFailed'), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader title={t('admVehiclesTitle')} subtitle={t('admVehiclesSub')} actions={<Button onClick={() => setAdding(true)}>+ {t('admAddVehicle')}</Button>} />
      <ListState loading={list.loading} failed={list.failed} empty={list.items.length === 0} onRetry={list.reload} rows={4}>
        <ul className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4">
          {list.items.map((m) => (
            <li key={m.id} className={`overflow-hidden rounded-2xl border border-border bg-card shadow-sm ${m.isActive ? '' : 'opacity-70'}`}>
              <VehicleImage slug={m.slug} name={m.name} sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw" className="aspect-[3/2]" />
              <div className="p-3.5">
                <h2 className="truncate font-extrabold text-brand-ink">{m.name}</h2>
                <p className="truncate text-xs text-muted" dir="ltr" style={{ textAlign: 'start' }}>{m.slug}</p>
                <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 text-sm font-bold text-brand-ink">
                  <span>{m.isActive ? t('admVehicleOn') : t('admVehicleOff')}</span>
                  <span className="relative inline-flex">
                    <input suppressHydrationWarning type="checkbox" role="switch" aria-label={`${t('admToggleVehicle')}: ${m.name}`} checked={m.isActive} disabled={busy === m.id} onChange={() => void toggle(m)} className="peer sr-only" />
                    <span aria-hidden="true" className="h-6 w-11 rounded-full bg-slate-300 transition peer-checked:bg-brand-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-ink" />
                    <span aria-hidden="true" className="absolute start-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5 peer-checked:bg-brand-lime" />
                  </span>
                </label>
              </div>
            </li>
          ))}
        </ul>
      </ListState>

      {adding ? (
        <Modal title={t('admAddVehicle')} onClose={close}>
          <form onSubmit={create} noValidate className="space-y-4 px-6 py-5">
            <div>
              <label htmlFor="vm-name" className="text-sm font-bold text-brand-ink">{t('admVehicleName')}</label>
              <input suppressHydrationWarning id="vm-name" dir="ltr" maxLength={80} value={name} placeholder="Renault Megane 4" onChange={(e) => { setName(e.target.value); if (!slugEdited) setSlug(suggestSlug(e.target.value)); }} className={`${field} border-border text-start`} autoFocus />
            </div>
            <div>
              <label htmlFor="vm-slug" className="text-sm font-bold text-brand-ink">{t('admVehicleSlug')}</label>
              <input suppressHydrationWarning id="vm-slug" dir="ltr" maxLength={40} value={slug} onChange={(e) => { setSlug(e.target.value.toLowerCase()); setSlugEdited(true); }} className={`${field} border-border text-start`} />
              <p className="mt-1.5 text-xs text-muted">{t('admSlugHint')}</p>
            </div>
            {problem ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{problem}</p> : null}
            <button type="submit" disabled={saving || !name.trim() || !slug.trim()} className="inline-flex h-12 w-full items-center justify-center rounded-lg bg-brand-lime font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">
              {saving ? t('apSaving') : t('admSave')}
            </button>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
