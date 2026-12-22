import type { TenantId } from "@ai-quotes/domain";

/** Runs one parameterized statement and returns its rows, unvalidated. */
export interface Queryable {
  query(sql: string, params?: readonly unknown[]): Promise<unknown[]>;
}

export interface OwnerTransaction extends Queryable {
  /** Runs a script of several statements. */
  executeScript(sql: string): Promise<void>;
}

/** Owner access, for migrations. Row-level security does not restrict it. */
export interface Database {
  transaction<T>(work: (tx: OwnerTransaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/**
 * A transaction restricted to one company. Repositories only accept this type,
 * so there is no way to call them without a company.
 */
export interface TenantTransaction extends Queryable {
  readonly tenantId: TenantId;
}

/** The only access handed to request handlers. */
export interface TenantDatabase {
  withTenant<T>(tenantId: TenantId, work: (tx: TenantTransaction) => Promise<T>): Promise<T>;
}
