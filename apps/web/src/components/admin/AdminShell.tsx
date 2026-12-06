'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { notFound, usePathname } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { useLocale } from '@/components/LocaleProvider';
import CarLoader from '@/components/ui/CarLoader';
import type { TranslationKey } from '@/lib/i18n';
import { AdminContext, canUse, STAFF_ROLES } from '@/components/admin/AdminContext';
import AdminSearch from '@/components/admin/AdminSearch';

type Access = 'checking' | 'signed-out' | 'forbidden' | 'ok';

/** Which roles each section is for. Mirrors the API's own checks; it only decides what to show. */
export const NAV: { href: string; label: TranslationKey; roles: readonly string[] }[] = [
  { href: '/admin', label: 'apNavDashboard', roles: STAFF_ROLES },
  { href: '/admin/orders', label: 'apNavOrders', roles: ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER'] },
  { href: '/admin/bookings', label: 'apNavBookings', roles: ['SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER'] },
  { href: '/admin/wholesale', label: 'apNavWholesale', roles: ['SUPER_ADMIN', 'ADMIN', 'WHOLESALE_MANAGER'] },
  { href: '/admin/sales', label: 'apNavSales', roles: ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER'] },
  { href: '/admin/products', label: 'apNavProducts', roles: ['SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER'] },
  { href: '/admin/customers', label: 'apNavCustomers', roles: ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER', 'SERVICE_MANAGER'] },
  { href: '/admin/listings', label: 'apNavListings', roles: ['SUPER_ADMIN', 'ADMIN', 'MARKETPLACE_MODERATOR'] },
  { href: '/admin/reports', label: 'apNavReports', roles: ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER'] },
  { href: '/admin/vehicles', label: 'apNavVehicles', roles: ['SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER'] },
  { href: '/admin/notifications', label: 'apNavNotifications', roles: STAFF_ROLES },
];


function HiddenNotFound(): never {
  notFound();
}

/**
 * Client shell for the staff area (mounted by app/admin/layout.tsx). It only decides what to show: every admin API call is authorised again on the server,
 * so this screen is a convenience, not the security boundary.
 */
export default function AdminShell({ children }: { children: React.ReactNode }) {
  const { t } = useLocale();
  const pathname = usePathname();
  const [access, setAccess] = useState<Access>('checking');
  const [roles, setRoles] = useState<string[]>([]);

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
        .then((me: { roles?: { role: { name: string } }[] }) => {
          const names = (me?.roles ?? []).map((r) => r.role.name);
          if (alive) setRoles(names);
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

  const gate =
    access === 'checking' ? (
      <div className="grid min-h-[50vh] place-items-center"><CarLoader label={t('loadingLabel')} /></div>
    ) : access !== 'ok' ? (
      // Visitors without a staff account get an ordinary 404, so the page does not reveal that a staff area exists.
      <HiddenNotFound />
    ) : null;

  return (
    <>
      {gate}
      {/* The page is always rendered (so Next can validate the route's instant shell and the page can start loading
          while the sign-in check runs), but stays hidden until the check passes. */}
      <div hidden={access !== 'ok'}>
        {access === 'ok' ? (
          <nav aria-label="Admin" className="border-b border-border bg-card">
            <div className="container-xl flex items-center gap-2 py-2">
            <ul className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {NAV.filter((n) => canUse(roles, n.roles)).map((n) => {
                const active = n.href === '/admin' ? pathname === '/admin' : pathname.startsWith(n.href);
                return (
                  <li key={n.href} className="shrink-0">
                    <Link
                      href={n.href}
                      aria-current={active ? 'page' : undefined}
                      className={`block rounded-lg px-3.5 py-2 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-brand-ink ${active ? 'bg-brand-ink text-brand-bone' : 'text-brand-ink/70 hover:bg-brand-ink/10 hover:text-brand-ink'}`}
                    >
                      {t(n.label)}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <AdminSearch />
            </div>
          </nav>
        ) : null}
        <AdminContext.Provider value={{ roles }}>{children}</AdminContext.Provider>
      </div>
    </>
  );
}
