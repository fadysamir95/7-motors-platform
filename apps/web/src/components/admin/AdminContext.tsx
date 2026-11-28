'use client';
import { createContext, useContext } from 'react';

type AdminContextValue = { roles: string[] };

export const AdminContext = createContext<AdminContextValue>({ roles: [] });

/** The signed-in staff member's roles. Used only to show what is relevant; the API decides what is allowed. */
export const useAdminRoles = () => useContext(AdminContext).roles;

export const STAFF_ROLES = ['SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER', 'INVENTORY_MANAGER', 'ORDER_MANAGER', 'MARKETPLACE_MODERATOR', 'WHOLESALE_MANAGER'];

export const canUse = (roles: string[], allowed: readonly string[]) => roles.some((r) => allowed.includes(r));
