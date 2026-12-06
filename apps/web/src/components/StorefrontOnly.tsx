'use client';
import { usePathname } from 'next/navigation';

/**
 * Shows its children everywhere except the staff area, which has its own header and navigation (components/admin).
 * It wraps the storefront's header, footer and floating bars from the root layout without touching them.
 */
export default function StorefrontOnly({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return null;
  return <>{children}</>;
}
