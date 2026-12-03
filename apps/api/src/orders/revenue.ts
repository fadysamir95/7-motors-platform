import { Prisma } from '@prisma/client';

/**
 * The one definition of a sale, used by every report and dashboard figure.
 *
 *   Net revenue = total of shipped orders - (shipped orders later returned, which stop being shipped)
 *
 * An order is a sale while its status is SHIPPED (older rows: DELIVERED/COMPLETED); cancelling happens before shipping and a
 * return changes the status to RETURNED, so neither counts. The day of a sale is the day it shipped (Cairo time), falling
 * back to the day it was placed for older rows that have no shipping time. Payment status plays no part.
 */
const TZ = 'Africa/Cairo';
const col = (alias: string | undefined, name: string) => (alias ? `${alias}."${name}"` : `"${name}"`);

/** SQL condition: the order is currently a sale. */
export const saleStatus = (alias?: string) => Prisma.raw(`${col(alias, 'status')} IN ('SHIPPED', 'DELIVERED', 'COMPLETED')`);
/** SQL condition: the order was returned. */
export const returnedStatus = (alias?: string) => Prisma.raw(`${col(alias, 'status')} = 'RETURNED'`);
/** SQL expression: the Cairo calendar day the sale counts on. */
export const saleDay = (alias?: string) =>
  Prisma.raw(`((COALESCE(${col(alias, 'shippedAt')}, ${col(alias, 'createdAt')}) AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}')::date`);
/** SQL expression: the Cairo day a return counts on (when it was returned; older rows without the time use the placing day). */
export const returnDay = (alias?: string) =>
  Prisma.raw(`((COALESCE(${col(alias, 'returnedAt')}, ${col(alias, 'createdAt')}) AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}')::date`);
