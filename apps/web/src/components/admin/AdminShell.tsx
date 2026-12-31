'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { notFound, usePathname, useRouter } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { notifyCartChanged } from '@/lib/cart';
import { useLocale } from '@/components/LocaleProvider';
import CarLoader from '@/components/ui/CarLoader';
import { AdminContext, STAFF_ROLES } from '@/components/admin/AdminContext';
import AdminHeader, { type AdminMe } from '@/components/admin/AdminHeader';
import AdminSidebar from '@/components/admin/AdminSidebar';
import NewRequestAlert from '@/components/admin/NewRequestAlert';
import { CloseIcon } from '@/components/ui/Icons';

// The section list lives in ./nav; this re-export keeps the old import path working.
export { NAV } from '@/components/admin/nav';

type Access = 'checking' | 'signed-out' | 'forbidden' | 'ok';

const SIDEBAR_KEY = 'adminSidebar';
const FOLDED_KEY = 'adminNavFolded';
const LARGE = '(min-width: 1024px)';
const subscribeLarge = (cb: () => void) => {
  const m = window.matchMedia(LARGE);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};

function HiddenNotFound(): never {
  notFound();
}

/**
 * Client shell for the staff area (mounted by app/admin/layout.tsx): one top header, a collapsible sidebar (a drawer on
 * phones) and the page. It only decides what to show: every admin API call is authorised again on the server,
 * so this screen is a convenience, not the security boundary.
 */
export default function AdminShell({ children }: { children: React.ReactNode }) {
  const { t } = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [access, setAccess] = useState<Access>('checking');
  const [me, setMe] = useState<AdminMe | null>(null);
  const [unread, setUnread] = useState(0);
  // null = nobody chose yet: the sidebar is full on a wide screen and icons-only on a tablet.
  const [pref, setPref] = useState<boolean | null>(null);
  const isLarge = useSyncExternalStore(subscribeLarge, () => window.matchMedia(LARGE).matches, () => true);
  const collapsed = pref ?? !isLarge;
  // Folded menu groups (id -> the path they were folded on), kept across pages and visits.
  const [folded, setFolded] = useState<Record<string, string>>({});
  // The phone drawer is "open for a given path", so moving to another page closes it.
  const [drawerAt, setDrawerAt] = useState<string | null>(null);
  const drawerOpen = drawerAt === pathname;
  const menuButton = useRef<HTMLButtonElement>(null);
  const roles = me?.roles ?? [];
  // Someone who only follows orders has no dashboard: the staff area opens on the orders list for them.
  const ordersOnly = roles.length > 0 && roles.every((r) => r === 'ORDER_MANAGER');
  const leaveDashboard = ordersOnly && pathname === '/admin';
  useEffect(() => {
    if (leaveDashboard) router.replace('/admin/orders');
  }, [leaveDashboard, router]);

  useEffect(() => {
    let alive = true;
    let token: string | null = null;
    try {
      token = localStorage.getItem('token');
    } catch {
      token = null;
    }
    const decide = (next: Access) => alive && setAccess(next);
    if (!token) {
      Promise.resolve().then(() => decide('signed-out'));
    } else {
      apiGet('/auth/me')
        .then((u: { email?: string; firstName?: string | null; lastName?: string | null; roles?: { role: { name: string } }[] }) => {
          const names = (u?.roles ?? []).map((r) => r.role.name);
          if (alive) setMe({ email: u?.email ?? '', name: [u?.firstName, u?.lastName].filter(Boolean).join(' '), roles: names });
          decide(names.some((n) => STAFF_ROLES.includes(n)) ? 'ok' : 'forbidden');
        })
        .catch(() => {
          // The server did not accept the token (expired, account disabled, or tampered with): forget it.
          try {
            localStorage.removeItem('token');
          } catch {
            // Storage can be blocked; the sign-in prompt below still shows.
          }
          decide('signed-out');
        });
    }
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_KEY);
      if (saved === '1' || saved === '0') Promise.resolve().then(() => setPref(saved === '1'));
    } catch {
      // Storage can be blocked: the sidebar then follows the screen width.
    }
  }, []);

  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '{}');
      if (raw && typeof raw === 'object') {
        const clean = Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
        Promise.resolve().then(() => setFolded(clean));
      }
    } catch {
      // Nothing saved, or storage is blocked: every group starts open.
    }
  }, []);

  const toggleGroup = (id: string, wasFolded: boolean) => {
    const next = { ...folded };
    if (wasFolded) delete next[id];
    else next[id] = pathname;
    setFolded(next);
    try {
      localStorage.setItem(FOLDED_KEY, JSON.stringify(next));
    } catch {
      // Not saved; the groups keep their state until the page is reloaded.
    }
  };

  const toggleCollapsed = () => {
    const next = !collapsed;
    setPref(next);
    try {
      localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0');
    } catch {
      // Not saved; the choice still applies until the page is reloaded.
    }
  };

  // How many alerts are waiting: refreshed every minute while the tab is open, when it is shown again and when the notifications page changes them.
  useEffect(() => {
    if (access !== 'ok') return;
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
  }, [access, pathname]);

  // The drawer: Esc closes it and gives the focus back; the page behind does not scroll.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerAt(null);
        menuButton.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [drawerOpen]);

  const signOut = useCallback(() => {
    try {
      localStorage.removeItem('token');
    } catch {
      // Storage can be blocked; leaving the page still ends the session in this tab.
    }
    notifyCartChanged();
    router.push('/');
  }, [router]);

  const gate =
    access === 'checking' ? (
      <div className="grid min-h-[50vh] place-items-center"><CarLoader label={t('loadingLabel')} /></div>
    ) : access !== 'ok' ? (
      // Visitors without a staff account get an ordinary 404, so the page does not reveal that a staff area exists.
      <HiddenNotFound />
    ) : null;

  const badges = { '/admin/notifications': unread };

  return (
    <>
      {gate}
      {/* The page is always rendered (so Next can validate the route's instant shell and the page can start loading
          while the sign-in check runs), but stays hidden until the check passes. */}
      <div hidden={access !== 'ok'}>
        <AdminContext.Provider value={{ roles }}>
          <AdminHeader me={me} unread={unread} menuOpen={drawerOpen} menuButtonRef={menuButton} onMenu={() => setDrawerAt(drawerOpen ? null : pathname)} onSignOut={signOut} />
          <div className="flex items-start">
            <aside
              className={`no-print sticky top-14 hidden h-[calc(100dvh-3.5rem)] shrink-0 border-e border-border bg-card transition-[width] duration-200 ease-out motion-reduce:transition-none md:block ${collapsed ? 'w-[4.5rem]' : 'w-64'}`}
            >
              <AdminSidebar roles={roles} collapsed={collapsed} onToggleCollapsed={toggleCollapsed} badges={badges} folded={folded} onToggleGroup={toggleGroup} />
            </aside>
            <div className="min-h-[calc(100dvh-3.5rem)] min-w-0 flex-1">{children}</div>
          </div>

          {access === 'ok' ? <NewRequestAlert roles={roles} /> : null}

          {drawerOpen ? (
            <div id="admin-drawer" className="no-print fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label={t('navMenuOpen')}>
              <button type="button" aria-label={t('navMenuClose')} tabIndex={-1} onClick={() => setDrawerAt(null)} className="absolute inset-0 bg-brand-ink/60 backdrop-blur-[2px]" />
              <div className="absolute inset-y-0 start-0 flex w-[min(20rem,85vw)] flex-col bg-card shadow-2xl">
                <div className="flex h-14 shrink-0 items-center justify-end border-b border-border px-3">
                  <button
                    type="button"
                    onClick={() => { setDrawerAt(null); menuButton.current?.focus(); }}
                    aria-label={t('navMenuClose')}
                    autoFocus
                    className="grid h-10 w-10 place-items-center rounded-lg text-brand-ink/70 transition hover:bg-brand-ink/10 hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink"
                  >
                    <CloseIcon />
                  </button>
                </div>
                <div className="min-h-0 flex-1">
                  <AdminSidebar roles={roles} collapsed={false} onNavigate={() => setDrawerAt(null)} badges={badges} folded={folded} onToggleGroup={toggleGroup} />
                </div>
              </div>
            </div>
          ) : null}
        </AdminContext.Provider>
      </div>
    </>
  );
}
