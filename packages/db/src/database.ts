import type { TenantId } from "@ai-quotes/domain";

/** Runs one parameterized statement and returns its rows, unvalidated. */
export interface Queryable {
  query(sql: string, params?: readonly unknown[]): Promise<unknown[]>;
}

/** Owner access: migrations only. Row-level security does not restrict it. */
export interface Database {
  /** Runs a script of several statements atomically. */
  executeScript(sql: string): Promise<void>;
  transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** The only access handed to request handlers. */
export interface TenantDatabase {
  withTenant<T>(tenantId: TenantId, work: (tx: Queryable) => Promise<T>): Promise<T>;
}
