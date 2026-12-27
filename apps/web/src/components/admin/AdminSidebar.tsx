'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale } from '@/components/LocaleProvider';
import { canUse } from '@/components/admin/AdminContext';
import { NAV_GROUPS, isActivePath, type NavIcon } from '@/components/admin/nav';
import {
  ActivityIcon, BellIcon, BookingsIcon, ChevronDownIcon, CollapseIcon, DashboardIcon, InboxIcon, OrdersIcon, PackageIcon, ReportsIcon, ReturnsIcon, SalesIcon, TagIcon, TruckIcon, UsersIcon, VehiclesIcon,
} from '@/components/admin/AdminIcons';

const ICONS: Record<NavIcon, (p: React.SVGProps<SVGSVGElement>) => React.ReactElement> = {
  dashboard: DashboardIcon, orders: OrdersIcon, sales: SalesIcon, returns: ReturnsIcon, shipping: TruckIcon, reports: ReportsIcon, parts: PackageIcon, vehicles: VehiclesIcon,
  customers: UsersIcon, requests: InboxIcon, bookings: BookingsIcon, listings: TagIcon, notifications: BellIcon, activity: ActivityIcon,
};

/**
 * The staff navigation: groups of links, each group can be folded; `collapsed` shows only icons (names become tooltips).
 * The same list is used in the fixed sidebar and in the phone drawer. Badges: the unread alerts count on Notifications (and
 * on the heading of a folded group that holds it).
 *
 * Which groups are folded is owned by the shell (`folded`: group id -> the path the person was on when folding it), so it
 * survives navigation and the drawer opening again. A group the person folded opens by itself when they go to another
 * page of that group; one folded while on a page of another group stays folded.
 */
export default function AdminSidebar({
  roles,
  collapsed,
  onToggleCollapsed,
  onNavigate,
  badges,
  folded,
  onToggleGroup,
}: {
  roles: string[];
  collapsed: boolean;
  /** Shown only when given (the drawer has its own close button). */
  onToggleCollapsed?: () => void;
  onNavigate?: () => void;
  badges: Partial<Record<string, number>>;
  folded: Record<string, string>;
  onToggleGroup: (id: string, wasFolded: boolean) => void;
}) {
  const { t } = useLocale();
  const pathname = usePathname();

  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => canUse(roles, i.roles)) })).filter((g) => g.items.length > 0);

  return (
    <nav aria-label="Admin" className="flex h-full flex-col">
      <div className="flex-1 space-y-1 overflow-y-auto overscroll-contain px-3 py-4">
        {groups.map((g) => {
          const hasActive = g.items.some((i) => isActivePath(pathname, i.href));
          const isFolded = !collapsed && g.id in folded && (!hasActive || folded[g.id] === pathname);
          const groupCount = g.items.reduce((n, i) => n + (badges[i.href] ?? 0), 0);
          return (
            <div key={g.id} className="pb-2">
              {collapsed ? (
                <div className="mx-3 mb-1.5 mt-2 border-t border-border" role="presentation" />
              ) : (
                <button
                  type="button"
                  onClick={() => onToggleGroup(g.id, isFolded)}
                  aria-expanded={!isFolded}
                  className="flex w-full items-center justify-between rounded-md px-3 py-1.5 text-xs font-extrabold uppercase tracking-wide text-muted transition hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink"
                >
                  <span className="min-w-0 truncate text-start">{t(g.label)}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {isFolded && groupCount > 0 ? <span className="h-2 w-2 rounded-full bg-red-600" aria-label={String(groupCount)} /> : null}
                    <ChevronDownIcon width={14} height={14} className={`transition-transform ${isFolded ? 'rtl:rotate-90 -rotate-90' : ''}`} />
                  </span>
                </button>
              )}
              {isFolded ? null : (
                <ul className="mt-0.5 space-y-0.5">
                  {g.items.map((item) => {
                    const active = isActivePath(pathname, item.href);
                    const Icon = ICONS[item.icon];
                    const count = badges[item.href] ?? 0;
                    const name = t(item.label);
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={onNavigate}
                          aria-current={active ? 'page' : undefined}
                          aria-label={collapsed ? (count > 0 ? `${name} (${count})` : name) : undefined}
                          title={collapsed ? name : undefined}
                          className={`group relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-brand-ink ${collapsed ? 'justify-center px-0' : ''} ${
                            active ? 'bg-brand-lime/25 text-brand-ink' : 'text-brand-ink/70 hover:bg-brand-ink/5 hover:text-brand-ink'
                          }`}
                        >
                          {active ? <span className="absolute inset-y-2 start-0 w-[3px] rounded-full bg-brand-lime-dark" aria-hidden="true" /> : null}
                          <Icon className={`shrink-0 ${active ? 'text-brand-ink' : 'text-brand-ink/60 group-hover:text-brand-ink'}`} />
                          {collapsed ? null : <span className="min-w-0 flex-1 truncate">{name}</span>}
                          {count > 0 ? (
                            collapsed ? (
                              <span className="absolute end-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-card" aria-hidden="true" />
                            ) : (
                              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1.5 text-[0.7rem] font-extrabold leading-none text-white">{count > 99 ? '99+' : count}</span>
                            )
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      {onToggleCollapsed ? (
        <div className="border-t border-border p-3">
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? t('adExpand') : t('adCollapse')}
            title={collapsed ? t('adExpand') : t('adCollapse')}
            className={`flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-bold text-brand-ink/70 transition hover:bg-brand-ink/5 hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink ${collapsed ? 'justify-center px-0' : ''}`}
          >
            <CollapseIcon collapsed={collapsed} />
            {collapsed ? null : <span>{t('adCollapse')}</span>}
          </button>
        </div>
      ) : null}
    </nav>
  );
}
