'use client';
import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale } from '@/components/LocaleProvider';
import { MenuIcon } from '@/components/ui/Icons';
import AdminSearch from '@/components/admin/AdminSearch';
import { sectionOf } from '@/components/admin/nav';
import { BellIcon, ChevronDownIcon, ExternalIcon, LogOutIcon, StoreIcon, UserIcon } from '@/components/admin/AdminIcons';

export type AdminMe = { email: string; name: string; roles: string[] };

const iconButton =
  'relative grid h-10 w-10 place-items-center rounded-lg text-brand-bone/90 transition hover:bg-white/10 hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-brand-lime';

/** The one top bar of the staff area: logo, where you are, search, store link, alerts, language and the account menu. */
export default function AdminHeader({
  me,
  unread,
  menuOpen,
  menuButtonRef,
  onMenu,
  onSignOut,
}: {
  me: AdminMe | null;
  unread: number;
  menuOpen: boolean;
  menuButtonRef: React.RefObject<HTMLButtonElement | null>;
  onMenu: () => void;
  onSignOut: () => void;
}) {
  const { t, locale, setLocale } = useLocale();
  const pathname = usePathname();
  const section = sectionOf(pathname);
  const [profileAt, setProfileAt] = useState<string | null>(null);
  const profileOpen = profileAt === pathname; // closes by itself when the page changes
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!profileOpen) return;
    const onDown = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileAt(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileAt(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [profileOpen]);

  const initial = (me?.name || me?.email || '?').trim().charAt(0).toUpperCase();
  const alerts = unread > 99 ? '99+' : String(unread);

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-white/10 bg-brand-ink text-brand-bone">
      <div className="flex h-full items-center gap-2 px-3 sm:gap-3 sm:px-4">
        <button
          ref={menuButtonRef}
          type="button"
          onClick={onMenu}
          aria-expanded={menuOpen}
          aria-controls="admin-drawer"
          aria-label={menuOpen ? t('navMenuClose') : t('navMenuOpen')}
          className={`${iconButton} md:hidden`}
        >
          <MenuIcon />
        </button>

        <Link href="/admin" className="shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-lime" aria-label="SEVEN MOTORS">
          <Image src="/brand/logo-dark-bg.png" alt="" width={3122} height={676} priority sizes="150px" className="h-6 w-auto sm:h-7" />
        </Link>

        {section ? (
          <p className="hidden min-w-0 items-center gap-2 border-s border-white/15 ps-3 text-sm lg:flex" aria-live="polite">
            <span className="truncate text-brand-bone/60">{t(section.group.label)}</span>
            <span className="text-brand-bone/30" aria-hidden="true">/</span>
            <span className="truncate font-extrabold">{t(section.item.label)}</span>
          </p>
        ) : null}

        <div className="flex min-w-0 flex-1 justify-end sm:justify-center">
          <AdminSearch />
        </div>

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          <Link href="/" target="_blank" rel="noopener" className={`${iconButton} hidden w-auto gap-2 px-3 text-sm font-bold lg:inline-flex lg:items-center`} aria-label={t('adViewStore')} title={t('adViewStore')}>
            <StoreIcon width={18} height={18} />
            <span>{t('adViewStore')}</span>
            <ExternalIcon width={13} height={13} className="opacity-60" />
          </Link>
          <Link href="/admin/notifications" className={iconButton} aria-label={unread > 0 ? `${t('apNavNotifications')} (${unread})` : t('apNavNotifications')} title={t('apNavNotifications')}>
            <BellIcon />
            {unread > 0 ? (
              <span className="absolute -end-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[0.7rem] font-extrabold leading-none text-white">{alerts}</span>
            ) : null}
          </Link>
          <button
            type="button"
            onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
            aria-label={t('switchLanguage')}
            lang={locale === 'ar' ? 'en' : 'ar'}
            className="hidden h-10 min-w-10 rounded-lg border border-white/25 px-3 text-sm font-bold transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand-lime sm:block"
          >
            {locale === 'ar' ? 'EN' : 'عربي'}
          </button>

          <div ref={profileRef} className="relative ms-1">
            <button
              type="button"
              onClick={() => setProfileAt(profileOpen ? null : pathname)}
              aria-expanded={profileOpen}
              aria-haspopup="menu"
              aria-label={t('adProfile')}
              className="flex h-10 items-center gap-1.5 rounded-lg px-1.5 transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand-lime"
            >
              <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-lime text-sm font-extrabold text-brand-ink">{me ? initial : <UserIcon width={16} height={16} />}</span>
              <ChevronDownIcon width={14} height={14} className="hidden opacity-70 sm:block" />
            </button>
            {profileOpen ? (
              <div role="menu" className="absolute end-0 top-12 z-50 w-64 overflow-hidden rounded-xl border border-border bg-card text-brand-ink shadow-[0_18px_40px_-12px_rgb(0_0_0/0.35)]">
                <div className="border-b border-border px-4 py-3">
                  <p className="text-xs text-muted">{t('adSignedInAs')}</p>
                  <p className="truncate font-extrabold" dir="auto">{me?.name || me?.email}</p>
                  {me?.name ? <p className="truncate text-sm text-muted" dir="ltr">{me.email}</p> : null}
                  {me?.roles.length ? <p className="mt-1 truncate text-xs font-bold text-brand-ink/60" dir="ltr">{me.roles.join(' · ')}</p> : null}
                </div>
                <div className="p-1.5">
                  <Link role="menuitem" href="/" target="_blank" rel="noopener" className="flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-bold transition hover:bg-brand-ink/5 lg:hidden">
                    <StoreIcon width={18} height={18} /> {t('adViewStore')}
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
                    lang={locale === 'ar' ? 'en' : 'ar'}
                    className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-start text-sm font-bold transition hover:bg-brand-ink/5 sm:hidden"
                  >
                    <span className="grid h-[18px] w-[18px] place-items-center text-xs">{locale === 'ar' ? 'EN' : 'ع'}</span> {locale === 'ar' ? 'English' : 'العربية'}
                  </button>
                  <button type="button" role="menuitem" onClick={onSignOut} className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-start text-sm font-bold text-red-700 transition hover:bg-red-50">
                    <LogOutIcon width={18} height={18} /> {t('hdSignOut')}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
