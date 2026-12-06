import { Prisma } from '@prisma/client';

/**
 * What a part's vehicle links carry when a product is returned: the model with its parent's name (so the storefront can
 * group versions under one model) and each year row with its engine (Megane IV, Captur). Read-only: matching is unchanged.
 */
export const COMPATIBILITY_INCLUDE = {
  model: { include: { parent: { select: { id: true, name: true } } } },
  years: { include: { variant: { include: { engineType: true } } } },
} satisfies Prisma.ProductVehicleCompatibilityInclude;
