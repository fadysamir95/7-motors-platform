'use client';
import { useState } from 'react';
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api';
import YearRange from '@/components/YearRange';
import { showToast } from '@/lib/toast';
import { useAdminList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import VehicleImage from '@/components/VehicleImage';
import VehicleGalleryField, { GALLERY_SIZE, emptySlots, type GallerySlots } from '@/components/admin/VehicleGalleryField';
import { Button } from '@/components/ui/Button';
import { ListState, PageHeader } from '@/components/admin/kit';
import ExportButton from '@/components/admin/ExportButton';
import { canUse, useAdminRoles } from '@/components/admin/AdminContext';

type Model = { id: string; slug: string; name: string; imageUrl?: string | null; yearFrom?: number | null; yearTo?: number | null; isActive: boolean; parentId?: string | null; childCount?: number };

const MIN_YEAR = 1950;

const DELETE_ROLES = ['SUPER_ADMIN', 'ADMIN'];

const field = 'mt-1.5 h-12 w-full rounded-xl border bg-card px-4 text-base text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';

/** "Renault Megane 4" -> "megane-4": a starting point for the short name that staff can edit. */
const suggestSlug = (name: string) =>
  name.toLowerCase().replace(/^renault\s+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export default function AdminVehiclesPage() {
  const { t } = useLocale();
  const list = useAdminList<Model>('/vehicles', {});
  const canDelete = canUse(useAdminRoles(), DELETE_ROLES);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Model | null>(null);
  const [deleting, setDeleting] = useState<Model | null>(null);
  const [removing, setRemoving] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [parentId, setParentId] = useState('');
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [stillProduced, setStillProduced] = useState(false);
  const [slots, setSlots] = useState<GallerySlots>(emptySlots);
  const [hadGallery, setHadGallery] = useState(false); // the saved version already has its five photos
  const [uploading, setUploading] = useState(false);
  const [loadingEdit, setLoadingEdit] = useState(false);
  const [slugEdited, setSlugEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const close = () => {
    setAdding(false);
    setSaving(false);
    setEditing(null);
    setName('');
    setSlug('');
    setParentId('');
    setYearFrom('');
    setYearTo('');
    setStillProduced(false);
    setSlots(emptySlots());
    setHadGallery(false);
    setUploading(false);
    setLoadingEdit(false);
    setSlugEdited(false);
    setProblem(null);
  };

  const openEdit = (m: Model) => {
    setEditing(m);
    setName(m.name);
    setSlug(m.slug);
    setParentId(m.parentId ?? '');
    setYearFrom(m.yearFrom ? String(m.yearFrom) : '');
    setYearTo(m.yearTo ? String(m.yearTo) : '');
    setStillProduced(Boolean(m.yearFrom) && !m.yearTo);
    setSlots(emptySlots());
    setHadGallery(false);
    setSlugEdited(true);
    setProblem(null);
    // The list does not carry the photos; the version's own record does.
    setLoadingEdit(true);
    apiGet<{ images?: { url: string }[] }>(`/vehicles/${m.id}`)
      .then((full) => {
        const urls = (full.images ?? []).map((i) => i.url);
        if (urls.length === GALLERY_SIZE) {
          setSlots(urls);
          setHadGallery(true);
        }
      })
      .catch(() => setProblem(t('admLoadError')))
      .finally(() => setLoadingEdit(false));
  };

  /** The message for the first thing wrong with the form, or null. The server checks the same rules again. */
  const validate = (): string | null => {
    const next = new Date().getFullYear() + 1;
    const from = Number(yearFrom);
    if (!/^\d{4}$/.test(yearFrom.trim()) || from < MIN_YEAR || from > next) return t('admVehicleYearInvalid');
    if (!stillProduced) {
      const to = Number(yearTo);
      if (!/^\d{4}$/.test(yearTo.trim()) || to < MIN_YEAR || to > next) return t('admVehicleYearToInvalid');
      if (from > to) return t('admVehicleYearOrder');
    }
    if (uploading) return t('admVehicleWaitUpload');
    const filled = slots.filter(Boolean).length;
    // A new version, or one that already has its photos, needs all five. An older version without any may be saved as it is.
    const mayStayEmpty = Boolean(editing) && !hadGallery && filled === 0;
    if (!mayStayEmpty && filled !== GALLERY_SIZE) return t('admVehicleNeedFive');
    return null;
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || loadingEdit) return;
    const invalid = validate();
    if (invalid) return setProblem(invalid);
    setSaving(true);
    setProblem(null);
    try {
      // An empty parent sends null, which takes a model out from under its parent; no last year means still produced.
      const images = slots.filter((u): u is string => Boolean(u));
      const body = {
        name: name.trim(),
        slug: slug.trim(),
        parentId: parentId || null,
        yearFrom: Number(yearFrom),
        yearTo: stillProduced ? null : Number(yearTo),
        ...(images.length === GALLERY_SIZE ? { images } : {}),
      };
      if (editing) await apiPatch(`/vehicles/${editing.id}`, body);
      else await apiPost('/vehicles', body);
      showToast({ message: t(editing ? 'admVehicleUpdated' : 'admVehicleSaved') });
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
      await apiPatch(`/vehicles/${m.id}`, { isActive: !m.isActive });
      showToast({ message: t('admStatusChanged') });
    } catch {
      list.update(m.id, { isActive: m.isActive });
      showToast({ message: t('admStatusFailed'), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!deleting || removing) return;
    setRemoving(true);
    try {
      await apiDelete(`/vehicles/${deleting.id}`);
      showToast({ message: t('admVehicleDeleted') });
      setDeleting(null);
      list.reload();
    } catch (err) {
      const inUse = err instanceof Error && /"statusCode":409/.test(err.message);
      showToast({ message: t(inUse ? 'admVehicleInUse' : 'admStatusFailed'), tone: 'error' });
      setDeleting(null);
    } finally {
      setRemoving(false);
    }
  };

  const formOpen = adding || editing !== null;
  const smallBtn = 'rounded-lg border border-border px-3 py-1.5 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink';

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader title={t('admVehiclesTitle')} subtitle={t('admVehiclesSub')} actions={<><ExportButton<Model> path="/vehicles" paged={false} filename="vehicles" columns={[
        { header: t('exName'), value: (m) => m.name },
        { header: t('exSlug'), value: (m) => m.slug },
        { header: t('exYear'), value: (m) => [m.yearFrom, m.yearTo].filter(Boolean).join(' - ') },
        { header: t('exActive'), value: (m) => (m.isActive ? t('exYes') : t('exNo')) },
      ]} /><Button onClick={() => setAdding(true)}>+ {t('admAddVehicle')}</Button></>} />
      <ListState loading={list.loading} failed={list.failed} empty={list.items.length === 0} onRetry={list.reload} rows={4}>
        <ul className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4">
          {list.items.map((m) => (
            <li key={m.id} className={`overflow-hidden rounded-2xl border border-border bg-card shadow-sm ${m.isActive ? '' : 'opacity-70'}`}>
              <VehicleImage slug={m.slug} imageUrl={m.imageUrl} name={m.name} sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw" className="aspect-[3/2]" />
              <div className="p-3.5">
                <h2 className="truncate font-extrabold text-brand-ink">{m.name}</h2>
                <p className="truncate text-xs text-muted" dir="ltr" style={{ textAlign: 'start' }}>{m.slug}</p>
                <YearRange from={m.yearFrom} to={m.yearTo} className="mt-0.5 text-sm font-bold text-brand-ink" />
                {m.parentId ? <p className="mt-1 truncate text-xs font-bold text-brand-ink">{t('admVehicleUnder').replace('{name}', list.items.find((x) => x.id === m.parentId)?.name ?? '')}</p> : null}
                {m.childCount ? <p className="mt-1 text-xs font-bold text-brand-ink">{t('vehVersions').replace('{n}', String(m.childCount))}</p> : null}
                <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 text-sm font-bold text-brand-ink">
                  <span>{m.isActive ? t('admVehicleOn') : t('admVehicleOff')}</span>
                  <span className="relative inline-flex">
                    <input suppressHydrationWarning type="checkbox" role="switch" aria-label={`${t('admToggleVehicle')}: ${m.name}`} checked={m.isActive} disabled={busy === m.id} onChange={() => void toggle(m)} className="peer sr-only" />
                    <span aria-hidden="true" className="h-6 w-11 rounded-full bg-slate-300 transition peer-checked:bg-brand-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-ink" />
                    <span aria-hidden="true" className="absolute start-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5 peer-checked:bg-brand-lime" />
                  </span>
                </label>
                <div className="mt-3 flex gap-2 border-t border-border pt-3">
                  <button type="button" onClick={() => openEdit(m)} className={smallBtn}>{t('apEdit')}</button>
                  {canDelete ? (
                    <button type="button" onClick={() => setDeleting(m)} className={`${smallBtn} text-red-700`}>{t('apDelete')}</button>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </ListState>

      {formOpen ? (
        <Modal title={editing ? t('admEditVehicle') : t('admAddVehicle')} onClose={close}>
          <form onSubmit={save} noValidate className="space-y-4 px-6 py-5">
            <div>
              <label htmlFor="vm-name" className="text-sm font-bold text-brand-ink">{t('admVehicleName')}</label>
              <input suppressHydrationWarning id="vm-name" dir="ltr" maxLength={80} value={name} placeholder="Renault Megane 4" onChange={(e) => { setName(e.target.value); if (!slugEdited) setSlug(suggestSlug(e.target.value)); }} className={`${field} border-border text-start`} autoFocus />
            </div>
            <div>
              <label htmlFor="vm-slug" className="text-sm font-bold text-brand-ink">{t('admVehicleSlug')}</label>
              <input suppressHydrationWarning id="vm-slug" dir="ltr" maxLength={40} value={slug} onChange={(e) => { setSlug(e.target.value.toLowerCase()); setSlugEdited(true); }} className={`${field} border-border text-start`} />
              <p className="mt-1.5 text-xs text-muted">{t('admSlugHint')}</p>
            </div>
            <div>
              <label htmlFor="vm-parent" className="text-sm font-bold text-brand-ink">{t('admVehicleParent')}</label>
              <select
                suppressHydrationWarning
                id="vm-parent"
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                disabled={Boolean(editing?.childCount)}
                className={`${field} border-border`}
              >
                <option value="">{t('admVehicleParentNone')}</option>
                {list.items.filter((x) => !x.parentId && x.id !== editing?.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <p className="mt-1.5 text-xs text-muted">{editing?.childCount ? t('admVehicleHasChildren') : t('admVehicleParentHint')}</p>
            </div>
            <div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="vm-from" className="text-sm font-bold text-brand-ink">{t('admVehicleYearFrom')}</label>
                  <input suppressHydrationWarning id="vm-from" dir="ltr" inputMode="numeric" maxLength={4} value={yearFrom} placeholder="2008" onChange={(e) => setYearFrom(e.target.value.replace(/\D/g, ''))} className={`${field} border-border text-start`} />
                </div>
                <div>
                  <label htmlFor="vm-to" className="text-sm font-bold text-brand-ink">{t('admVehicleYearTo')}</label>
                  <input suppressHydrationWarning id="vm-to" dir="ltr" inputMode="numeric" maxLength={4} value={stillProduced ? '' : yearTo} placeholder="2016" disabled={stillProduced} onChange={(e) => setYearTo(e.target.value.replace(/\D/g, ''))} className={`${field} border-border text-start disabled:bg-slate-100`} />
                </div>
              </div>
              <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-sm font-bold text-brand-ink">
                <input suppressHydrationWarning type="checkbox" checked={stillProduced} onChange={(e) => setStillProduced(e.target.checked)} className="h-4 w-4 accent-brand-ink" />
                {t('admVehicleStillProduced')}
              </label>
              <p className="mt-1.5 text-xs text-muted">{t('admVehicleYearsHint')}</p>
            </div>
            <VehicleGalleryField slots={slots} onChange={setSlots} onBusyChange={setUploading} />
            {editing && !hadGallery && !loadingEdit ? <p className="text-xs font-semibold text-amber-900">{t('admVehicleLegacyNote')}</p> : null}
            {problem ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{problem}</p> : null}
            <button type="submit" disabled={saving || uploading || loadingEdit || !name.trim() || !slug.trim()} className="inline-flex h-12 w-full items-center justify-center rounded-lg bg-brand-lime font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">
              {saving ? t('apSaving') : t('admSave')}
            </button>
          </form>
        </Modal>
      ) : null}

      {deleting ? (
        <Modal title={t('admDeleteVehicleTitle')} onClose={() => setDeleting(null)}>
          <div className="space-y-5 px-6 py-5">
            <p className="text-brand-ink">{t('admDeleteVehicleBody').replace('{name}', deleting.name || deleting.slug)}</p>
            <div className="flex gap-3">
              <button type="button" onClick={() => setDeleting(null)} className="inline-flex h-12 flex-1 items-center justify-center rounded-lg border border-border font-semibold text-brand-ink hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink">{t('admCancel')}</button>
              <button type="button" onClick={() => void remove()} disabled={removing} className="inline-flex h-12 flex-1 items-center justify-center rounded-lg bg-red-700 font-semibold text-white transition hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:opacity-60">{t('apDelete')}</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
