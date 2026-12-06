import type { Bucket, SeriesPoint } from '@/components/admin/SalesChart';

export type Preset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'lastMonth' | 'year' | 'custom';
export type Change = { revenue: number | null; orders: number | null; averageOrder: number | null; units: number | null };
export type BookingCounts = { total: number; awaiting: number; confirmed: number; completed: number; cancelled: number };
export type CategorySale = { id: string | null; slug: string | null; nameAr: string | null; nameEn: string | null; units: number; revenue: string };

export type Stats = {
  period: { preset: Preset; from: string; to: string; days: number; bucket: Bucket; previous: { from: string; to: string } };
  sales: null | {
    revenue: string; orders: number; averageOrder: string; units: number; shippingFees: string;
    change: Change; series: SeriesPoint[]; ordersByStatus: Record<string, number>; salesByCategory: CategorySale[];
    shippedOrders: number; pendingOrders: number; cancelledOrders: number; grossRevenue: string; netRevenue: string; activeOrders: number;
    returns: { orders: number; amount: string };
  };
  bookings: null | { today: BookingCounts; period: BookingCounts; upcoming: number };
  alerts: { lowStock: number | null; outOfStock: number | null; ordersAwaitingPayment: number | null; bookingsAwaitingConfirmation: number | null };
};

export type RecentOrder = { id: string; orderNumber: string; status: string; total: string; createdAt: string; guestName: string | null; customer: { fullName: string } | null };
export type RecentBooking = { id: string; bookingRef: string; status: string; date: string; startTime: string; fullName: string; createdAt: string };
export type AuditEntry = { id: string; action: string; entityType: string; createdAt: string };

export type Loaded<T> = { key: string; data: T | null; failed: boolean };
