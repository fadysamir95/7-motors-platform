'use client';
import { useEffect, useState } from 'react';
import { apiDelete, apiPatch, apiPost, apiUpload } from '@/lib/api';
import { showToast } from '@/lib/toast';
import { useAdminList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import VehicleImage from '@/components/VehicleImage';
import { Button } from '@/components/ui/Button';
import { ListState, PageHeader } from '@/components/admin/kit';
import { canUse, useAdminRoles } from '@/components/admin/AdminContext';

type Model = { id: string; slug: string; name: string; imageUrl?: string | null; isActive: boolean };

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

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
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [dropPhoto, setDropPhoto] = useState(false);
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
    setPhoto(null);
    setDropPhoto(false);
    setSlugEdited(false);
    setProblem(null);
  };

  const openEdit = (m: Model) => {
    setEditing(m);
    setName(m.name);
    setSlug(m.slug);
    setPhoto(null);
    setDropPhoto(false);
    setSlugEdited(true);
    setProblem(null);
  };

  // The local preview of a chosen file is released when the choice changes or the page goes away.
  useEffect(() => (photo ? () => URL.revokeObjectURL(photo.url) : undefined), [photo]);

  const choose = (picked: File | undefined) => {
    if (!picked) return;
    if (!IMAGE_TYPES.includes(picked.type)) return setProblem(t('admVehicleImageType'));
    if (picked.size > MAX_IMAGE_BYTES) return setProblem(t('admVehicleImageTooBig'));
    setProblem(null);
    setDropPhoto(false);
    setPhoto({ file: picked, url: URL.createObjectURL(picked) });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setProblem(null);
    try {
      const body = { name: name.trim(), slug: slug.trim() };
      const saved = editing ? await apiPatch(`/vehicles/${editing.id}`, body) : await apiPost('/vehicles', body);
      let photoFailed = false;
      try {
        if (photo) await apiUpload(`/vehicles/${saved.id}/image`, photo.file);
        else if (dropPhoto && editing) await apiDelete(`/vehicles/${editing.id}/image`);
      } catch {
        photoFailed = true;
      }
      showToast(photoFailed ? { message: t('admVehicleImageFailed'), tone: 'error' } : { message: t(editing ? 'admVehicleUpdated' : 'admVehicleSaved') });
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
      <PageHeader title={t('admVehiclesTitle')} subtitle={t('admVehiclesSub')} actions={<Button onClick={() => setAdding(true)}>+ {t('admAddVehicle')}</Button>} />
      <ListState loading={list.loading} failed={list.failed} empty={list.items.length === 0} onRetry={list.reload} rows={4}>
        <ul className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4">
          {list.items.map((m) => (
            <li key={m.id} className={`overflow-hidden rounded-2xl border border-border bg-card shadow-sm ${m.isActive ? '' : 'opacity-70'}`}>
              <VehicleImage slug={m.slug} imageUrl={m.imageUrl} name={m.name} sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw" className="aspect-[3/2]" />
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
              <span className="text-sm font-bold text-brand-ink">{t('admVehicleImage')}</span>
              <div className="mt-1.5 overflow-hidden rounded-xl border border-border">
                <VehicleImage
                  key={photo?.url ?? (dropPhoto ? 'none' : editing?.imageUrl ?? 'none')}
                  imageUrl={photo?.url ?? (dropPhoto ? null : editing?.imageUrl ?? null)}
                  slug={dropPhoto || !editing ? null : editing.slug}
                  name={name || slug}
                  sizes="400px"
                  className="aspect-[3/2]"
                />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-border px-4 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-within:outline-2 focus-within:outline-brand-ink">
                  {photo || editing?.imageUrl ? t('admVehicleImageChange') : t('admVehicleImageChoose')}
                  <input suppressHydrationWarning type="file" accept={IMAGE_TYPES.join(',')} className="sr-only" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                {photo || (editing?.imageUrl && !dropPhoto) ? (
                  <button type="button" onClick={() => { setPhoto(null); setDropPhoto(Boolean(editing?.imageUrl)); }} className="inline-flex h-10 items-center rounded-lg px-3 text-sm font-bold text-red-700 transition hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-700">
                    {t('admVehicleImageRemove')}
                  </button>
                ) : null}
              </div>
              <p className="mt-1.5 text-xs text-muted">{t('admVehicleImageHint')}</p>
            </div>
            {problem ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{problem}</p> : null}
            <button type="submit" disabled={saving || !name.trim() || !slug.trim()} className="inline-flex h-12 w-full items-center justify-center rounded-lg bg-brand-lime font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">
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
