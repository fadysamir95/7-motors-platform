import React from 'react';
import { CalendarIcon, CarIcon, SearchIcon, StoreIcon } from '@/components/ui/Icons';

type IconProps = React.SVGProps<SVGSVGElement>;

/** Same drawing style as `components/ui/Icons.tsx` (24 px grid, 1.75 stroke); the shapes follow the Lucide set. No icon package is installed. */
function Svg({ children, ...props }: IconProps & { children: React.ReactNode }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}>
      {children}
    </svg>
  );
}

export const DashboardIcon = (p: IconProps) => <Svg {...p}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></Svg>;
export const OrdersIcon = (p: IconProps) => <Svg {...p}><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" /><path d="M3 6h18" /><path d="M16 10a4 4 0 0 1-8 0" /></Svg>;
export const SalesIcon = (p: IconProps) => <Svg {...p}><path d="M4 2v20l2-1.5L8 22l2-1.5L12 22l2-1.5L16 22l2-1.5L20 22V2l-2 1.5L16 2l-2 1.5L12 2l-2 1.5L8 2 6 3.5z" /><path d="M8 8h8M8 12h8M8 16h5" /></Svg>;
export const ReturnsIcon = (p: IconProps) => <Svg {...p}><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></Svg>;
export const TruckIcon = (p: IconProps) => <Svg {...p}><path d="M2 6h11v10H2zM13 9h4l4 4v3h-8z" /><circle cx="7" cy="18" r="2" /><circle cx="17" cy="18" r="2" /></Svg>;
export const ReportsIcon = (p: IconProps) => <Svg {...p}><path d="M3 3v18h18" /><path d="M8 17v-6M13 17V7M18 17V9" /></Svg>;
export const PackageIcon = (p: IconProps) => <Svg {...p}><path d="M12 3 4 7.5v9L12 21l8-4.5v-9z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" /></Svg>;
export const UsersIcon = (p: IconProps) => <Svg {...p}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" /></Svg>;
export const InboxIcon = (p: IconProps) => <Svg {...p}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><path d="M8 9h8M8 13h5" /></Svg>;
export const TagIcon = (p: IconProps) => <Svg {...p}><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z" /><circle cx="7" cy="7" r="1.2" /></Svg>;
export const ActivityIcon = (p: IconProps) => <Svg {...p}><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></Svg>;
export const BellIcon = (p: IconProps) => <Svg {...p}><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z" /><path d="M10 20a2 2 0 0 0 4 0" /></Svg>;
export const ChevronDownIcon = (p: IconProps) => <Svg {...p}><path d="m6 9 6 6 6-6" /></Svg>;
/** Points toward the sidebar's edge (left in LTR, right in RTL); turned around when the sidebar is collapsed. */
export const CollapseIcon = ({ collapsed, className = '', ...p }: IconProps & { collapsed?: boolean }) => (
  <Svg {...p} className={`transition-transform rtl:-scale-x-100 ${collapsed ? 'rotate-180' : ''} ${className}`}><path d="m11 17-5-5 5-5M18 17l-5-5 5-5" /></Svg>
);
export const ExternalIcon = (p: IconProps) => <Svg {...p}><path d="M15 3h6v6" /><path d="M10 14 21 3" /><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></Svg>;
export const LogOutIcon = (p: IconProps) => <Svg {...p} className={`rtl:-scale-x-100 ${p.className ?? ''}`}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5M21 12H9" /></Svg>;
export const UserIcon = (p: IconProps) => <Svg {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></Svg>;

export { CalendarIcon as BookingsIcon, CarIcon as VehiclesIcon, SearchIcon, StoreIcon };
