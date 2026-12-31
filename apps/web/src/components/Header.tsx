'use client';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useLocale } from '@/components/LocaleProvider';
import { notifyCartChanged, useCartCount } from '@/lib/cart';
import HeaderSearch from '@/components/HeaderSearch';
import MyCarButton from '@/components/MyCarButton';
import FavoritesLink from '@/components/FavoritesLink';
import { apiGet } from '@/lib/api';
import { STAFF_ROLES } from '@/components/admin/AdminContext';
import { CartIcon, CloseIcon, MenuIcon } from '@/components/ui/Icons';
import type { TranslationKey } from '@/lib/i18n';

const NAV: { href: string; label: TranslationKey }[] = [
  { href: '/', label: 'home' },
  { href: '/vehicles', label: 'spareParts' },
  { href: '/booking', label: 'bookService' },
  { href: '/marketplace', label: 'navMarketplace' },
  { href: '/wholesale', label: 'wholesale' },
  { href: '/maintenance-contracts', label: 'navContracts' },
];

function isActive(pathname: string, href: string) {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function Header() {
  const { t, locale, setLocale } = useLocale();
  const cartCount = useCartCount();
  const pathname = usePathname();
  // The menu is "open for a given path", so navigating automatically closes it.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const setOpen = (v: boolean) => setOpenAt(v ? pathname : null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const [isStaff, setIsStaff] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [unread, setUnread] = useState(0);

  const signOut = () => {
    try {
      localStorage.removeItem('token');
    } catch {
      // Storage can be blocked; the state below still clears the UI.
    }
    notifyCartChanged(); // the badge must stop showing the account's cart
    setSignedIn(false);
    setIsStaff(false);
    setOpenAt(null);
    router.push('/');
  };

  // Show the admin badge only when the server confirms a staff account. Re-checked on navigation, so signing in or out is picked up.
  useEffect(() => {
    let alive = true;
    let token: string | null = null;
    try {
      token = localStorage.getItem('token');
    } catch {
      token = null;
    }
    if (!token) {
      Promise.resolve().then(() => {
        if (!alive) return;
        setIsStaff(false);
        setSignedIn(false);
      });
    } else {
      apiGet('/auth/me')
        .then((me: { roles?: { role: { name: string } }[] }) => {
          if (!alive) return;
          setSignedIn(true);
          setIsStaff((me?.roles ?? []).some((r) => STAFF_ROLES.includes(r.role.name)));
        })
        .catch(() => {
          if (!alive) return;
          setIsStaff(false);
          setSignedIn(false);
        });
    }
    return () => {
      alive = false;
    };
  }, [pathname]);

  // Close on Escape and return focus to the toggle.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenAt(null);
        menuButton.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const linkClass = (active: boolean) =>
    `relative whitespace-nowrap py-2 text-sm font-medium transition-colors hover:text-brand-lime focus-visible:outline-none focus-visible:text-brand-lime ${
      active ? 'text-brand-lime' : 'text-brand-bone/90'
    }`;

  // Staff see how many alerts are waiting, refreshed every minute while the tab is open and when they come back to it.
  useEffect(() => {
    if (!isStaff) return;
    let alive = true;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      apiGet<number>('/notifications/unread-count')
        .then((n) => alive && setUnread(Number(n) || 0))
        .catch(() => undefined);
    };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('notifications:changed', refresh);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('notifications:changed', refresh);
    };
  }, [isStaff, pathname]);
  const alerts = isStaff ? unread : 0;

  const toggleLocale = () => setLocale(locale === 'ar' ? 'en' : 'ar');

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-brand-ink/95 text-brand-bone backdrop-blur supports-[backdrop-filter]:bg-brand-ink/85">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-2 focus:z-50 focus:rounded-md focus:bg-brand-lime focus:px-4 focus:py-2 focus:text-brand-ink"
      >
        {t('skipToContent')}
      </a>
      <div className="container-xl flex h-16 items-center justify-between gap-2 sm:gap-4">
        <Link href="/" className="shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-lime" aria-label="SEVEN MOTORS">
          <Image src="/brand/logo-dark-bg.png" alt="" width={3122} height={676} priority sizes="150px" className="h-7 w-auto sm:h-8" />
        </Link>

        <div className="flex items-center gap-0.5 sm:gap-2">
          {isStaff ? (
            <Link
              href="/admin/notifications"
              aria-label={alerts > 0 ? `${t('apNavNotifications')} (${alerts})` : t('apNavNotifications')}
              className="relative hidden h-10 w-10 place-items-center rounded-lg text-brand-bone/90 transition hover:bg-white/10 hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-brand-lime sm:grid"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z" />
                <path d="M10 20a2 2 0 0 0 4 0" />
              </svg>
              {alerts > 0 ? (
                <span className="absolute -end-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[0.7rem] font-extrabold leading-none text-white">
                  {alerts > 99 ? '99+' : alerts}
                </span>
              ) : null}
            </Link>
          ) : null}
          {isStaff ? (
            <Link
              href="/admin"
              aria-label={t('hdAdminBadgeLabel')}
              title={t('hdAdminBadgeLabel')}
              className={`inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand-lime px-3 text-sm font-extrabold text-brand-ink transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-lime ${
                pathname.startsWith('/admin') ? 'ring-2 ring-white/60' : ''
              }`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6l8-3z" />
                <path d="M9 12l2 2 4-4" />
              </svg>
              <span className="hidden sm:inline lg:hidden xl:inline">{t('hdAdminBadge')}</span>
            </Link>
          ) : null}
          <HeaderSearch />
          <MyCarButton variant="bar" />
          <FavoritesLink variant="bar" />
          <Link
            href="/cart"
            aria-label={cartCount > 0 ? `${t('cart')} (${cartCount})` : t('cart')}
            className="relative grid h-10 w-10 place-items-center rounded-lg text-brand-bone/90 transition hover:bg-white/10 hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-brand-lime"
          >
            <CartIcon />
            {cartCount > 0 ? (
              <span key={cartCount} className="cart-pop absolute -end-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-brand-lime px-1 text-[0.7rem] font-extrabold leading-none text-brand-ink">
                {cartCount > 99 ? '99+' : cartCount}
              </span>
            ) : null}
          </Link>
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={t('switchLanguage')}
            lang={locale === 'ar' ? 'en' : 'ar'}
            className="h-10 min-w-10 rounded-lg border border-white/25 px-3 text-sm font-bold transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand-lime"
          >
            {locale === 'ar' ? 'EN' : 'عربي'}
          </button>
          {signedIn ? (
            <button
              type="button"
              onClick={signOut}
              aria-label={t('hdSignOut')}
              title={t('hdSignOut')}
              className="hidden h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/25 px-3 text-sm font-bold transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand-lime md:inline-flex"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="rtl:-scale-x-100">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <path d="M16 17l5-5-5-5M21 12H9" />
              </svg>
              <span className="hidden md:inline lg:hidden xl:inline">{t('hdSignOut')}</span>
            </button>
          ) : null}
          <button
            ref={menuButton}
            type="button"
            className="grid h-10 w-10 place-items-center rounded-lg transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand-lime lg:hidden"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? t('navMenuClose') : t('navMenuOpen')}
          >
            {open ? <CloseIcon /> : <MenuIcon />}
          </button>
        </div>
      </div>

      {/* The section links have their own row on large screens: beside the logo and the staff buttons they did not fit. */}
      <nav aria-label={t('navMain')} className="container-xl hidden h-10 items-center gap-6 border-t border-white/10 lg:flex xl:gap-8">
        {NAV.map((n) => {
          const active = isActive(pathname, n.href);
          return (
            <Link key={n.href} href={n.href} aria-current={active ? 'page' : undefined} className={linkClass(active)}>
              {t(n.label)}
              <span
                className={`absolute inset-x-0 -bottom-px h-0.5 origin-center rounded-full bg-brand-lime transition-transform ${
                  active ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
            </Link>
          );
        })}
      </nav>

      {open ? (
        <nav id="mobile-menu" aria-label={t('navMain')} className="border-t border-white/10 bg-brand-ink lg:hidden">
          <ul className="container-xl flex flex-col py-2">
            {NAV.map((n) => {
              const active = isActive(pathname, n.href);
              return (
                <li key={n.href}>
                  <Link
                    href={n.href}
                    aria-current={active ? 'page' : undefined}
                    className={`block rounded-lg px-3 py-3 text-base font-medium transition hover:bg-white/5 ${
                      active ? 'bg-white/5 text-brand-lime' : 'text-brand-bone/90'
                    }`}
                  >
                    {t(n.label)}
                  </Link>
                </li>
              );
            })}
            <li className="sm:hidden">
              <MyCarButton variant="menu" onOpen={() => setOpen(false)} />
            </li>
            <li className="sm:hidden">
              <FavoritesLink variant="menu" onOpen={() => setOpen(false)} />
            </li>
            {isStaff ? (
              <li className="sm:hidden">
                <Link href="/admin/notifications" className="flex items-center justify-between rounded-lg px-3 py-3 text-base font-medium text-brand-bone/90 transition hover:bg-white/5">
                  {t('apNavNotifications')}
                  {alerts > 0 ? <span className="grid h-6 min-w-6 place-items-center rounded-full bg-red-600 px-1.5 text-xs font-extrabold text-white">{alerts > 99 ? '99+' : alerts}</span> : null}
                </Link>
              </li>
            ) : null}
            {signedIn ? (
              <li className="md:hidden">
                <button type="button" onClick={signOut} className="block w-full rounded-lg px-3 py-3 text-start text-base font-medium text-brand-bone/90 transition hover:bg-white/5">
                  {t('hdSignOut')}
                </button>
              </li>
            ) : null}
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
