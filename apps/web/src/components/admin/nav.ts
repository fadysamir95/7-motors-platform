import type { TranslationKey } from '@/lib/i18n';
import { STAFF_ROLES } from '@/components/admin/AdminContext';

const ORDER = ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER'] as const;
const ADMINS = ['SUPER_ADMIN', 'ADMIN'] as const;
// The order follow-up account works on orders only: no dashboard figures, customers or reports.
const DASHBOARD = STAFF_ROLES.filter((r) => r !== 'ORDER_MANAGER');
const SERVICE = ['SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER'] as const;
const STOCK = ['SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER'] as const;
const TRADE = ['SUPER_ADMIN', 'ADMIN', 'WHOLESALE_MANAGER'] as const;

export type NavIcon = 'dashboard' | 'orders' | 'sales' | 'returns' | 'shipping' | 'reports' | 'parts' | 'vehicles' | 'customers' | 'requests' | 'bookings' | 'listings' | 'notifications' | 'activity';
export type NavItem = { href: string; label: TranslationKey; roles: readonly string[]; icon: NavIcon };
export type NavGroup = { id: string; label: TranslationKey; items: NavItem[] };

/**
 * The staff area's sections, in groups: the one place that lists them (the sidebar, the page title and the dashboard's
 * shortcut cards all read it). `roles` only decides what to show; every admin API call is authorised again on the server.
 */
export const NAV_GROUPS: NavGroup[] = [
  { id: 'overview', label: 'agOverview', items: [{ href: '/admin', label: 'apNavDashboard', roles: DASHBOARD, icon: 'dashboard' }] },
  {
    id: 'sales',
    label: 'agSales',
    items: [
      { href: '/admin/orders', label: 'apNavOrders', roles: ORDER, icon: 'orders' },
      { href: '/admin/shipping', label: 'apNavShipping', roles: ORDER, icon: 'shipping' },
      { href: '/admin/sales', label: 'apNavSales', roles: ORDER, icon: 'sales' },
      { href: '/admin/returns', label: 'apNavReturns', roles: ORDER, icon: 'returns' },
    ],
  },
  {
    id: 'automotive',
    label: 'agAutomotive',
    items: [
      { href: '/admin/listings', label: 'apNavListings', roles: ['SUPER_ADMIN', 'ADMIN', 'MARKETPLACE_MODERATOR'], icon: 'listings' },
      { href: '/admin/bookings', label: 'apNavBookings', roles: SERVICE, icon: 'bookings' },
    ],
  },
  {
    id: 'catalog',
    label: 'agCatalog',
    items: [
      { href: '/admin/products', label: 'apNavProducts', roles: STOCK, icon: 'parts' },
      { href: '/admin/vehicles', label: 'apNavVehicles', roles: STOCK, icon: 'vehicles' },
      { href: '/admin/search-misses', label: 'apNavSearchMisses', roles: STOCK, icon: 'reports' },
    ],
  },
  {
    id: 'customers',
    label: 'agCustomers',
    items: [
      { href: '/admin/customers', label: 'apNavCustomers', roles: ['SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER'], icon: 'customers' },
    ],
  },
  {
    id: 'requests',
    label: 'agRequests',
    items: [
      { href: '/admin/wholesale', label: 'apNavTraders', roles: TRADE, icon: 'requests' },
      { href: '/admin/maintenance-contracts', label: 'apNavContracts', roles: TRADE, icon: 'bookings' },
      { href: '/admin/part-requests', label: 'apNavPartRequests', roles: TRADE, icon: 'parts' },
      { href: '/admin/stock-alerts', label: 'apNavStockAlerts', roles: TRADE, icon: 'notifications' },
      { href: '/admin/car-interest', label: 'apNavCarInterest', roles: TRADE, icon: 'vehicles' },
    ],
  },
  { id: 'reports', label: 'agReports', items: [{ href: '/admin/reports', label: 'apNavReports', roles: ADMINS, icon: 'reports' }] },
  {
    id: 'system',
    label: 'agSystem',
    items: [
      { href: '/admin/notifications', label: 'apNavNotifications', roles: STAFF_ROLES, icon: 'notifications' },
      { href: '/admin/activity', label: 'apNavActivity', roles: ['SUPER_ADMIN', 'ADMIN'], icon: 'activity' },
    ],
  },
];

/** Every section as one list (the dashboard's shortcut cards use it). */
export const NAV: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

export const isActivePath = (pathname: string, href: string) => (href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`));

/** The section a path belongs to (its group and item), for the page title; null on a path the list does not know. */
export function sectionOf(pathname: string): { group: NavGroup; item: NavItem } | null {
  let best: { group: NavGroup; item: NavItem } | null = null;
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (isActivePath(pathname, item.href) && (!best || item.href.length > best.item.href.length)) best = { group, item };
    }
  }
  return best;
}
