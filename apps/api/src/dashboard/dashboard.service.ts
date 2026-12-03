import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ACTIVE_STATUSES, SALE_STATUSES } from '../orders/order-state';

@Injectable()
export class DashboardService {
  constructor(private prisma: PrismaService) {}

  async overview() {
    const [
      totalRevenueAgg,
      totalOrders,
      pendingOrders,
      completedOrders,
      totalProducts,
      lowStockProducts,
      totalCustomers,
      pendingBookings,
      confirmedBookings,
      wholesaleRequests,
      pendingListings,
      publishedListings,
      ordersByStatusRows,
    ] = await Promise.all([
      this.prisma.order.aggregate({ _sum: { total: true }, where: { status: { in: [...SALE_STATUSES] } } }),
      this.prisma.order.count(),
      this.prisma.order.count({ where: { status: { in: [...ACTIVE_STATUSES] } } }),
      this.prisma.order.count({ where: { status: { in: [...SALE_STATUSES] } } }),
      this.prisma.product.count(),
      this.prisma.inventory.count({ where: { stock: { lte: 5 } } }),
      this.prisma.customerProfile.count(),
      this.prisma.serviceBooking.count({ where: { status: 'PENDING_CONFIRMATION' } }),
      this.prisma.serviceBooking.count({ where: { status: 'CONFIRMED' } }),
      this.prisma.wholesaleRequest.count(),
      this.prisma.carListing.count({ where: { status: 'PENDING_REVIEW' } }),
      this.prisma.carListing.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    return {
      totalRevenue: totalRevenueAgg._sum.total || 0,
      totalOrders,
      pendingOrders,
      completedOrders,
      totalProducts,
      lowStockProducts,
      totalCustomers,
      pendingBookings,
      confirmedBookings,
      wholesaleRequests,
      pendingListings,
      publishedListings,
      ordersByStatus: Object.fromEntries(ordersByStatusRows.map((r) => [r.status, r._count._all])),
    };
  }
}
