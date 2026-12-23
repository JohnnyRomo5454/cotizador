import type { Role } from "@ai-quotes/domain";

/**
 * Employees prepare quotes and look after customers. Prices, costs, settings
 * and anything that reaches the customer belong to the owner.
 */
const PERMISSIONS = {
  "company:read": ["owner", "employee"],
  "company:write": ["owner"],
  "customers:read": ["owner", "employee"],
  "customers:write": ["owner", "employee"],
  "prices:read": ["owner", "employee"],
  "prices:write": ["owner"],
  "costs:read": ["owner"],
  "quotes:read": ["owner", "employee"],
  "quotes:write": ["owner", "employee"],
  "quotes:send": ["owner"],
  "ai:use": ["owner", "employee"],
  "ai:usage": ["owner"],
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}
