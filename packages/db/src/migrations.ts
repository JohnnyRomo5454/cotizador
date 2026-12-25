import { z } from "zod";
import type { Database } from "./database.ts";

/** Role used for all request traffic. It owns nothing and cannot log in. */
export const APP_ROLE = "ai_quotes_app";

interface Migration {
  readonly id: string;
  readonly sql: string;
}

const CURRENT_TENANT = "nullif(current_setting('app.tenant_id', true), '')::uuid";
/** Largest integer that JavaScript numbers hold exactly. */
const MAX_INTEGER = String(Number.MAX_SAFE_INTEGER);

/** The first tables and what the application role may do with them. History cannot be rewritten. */
const FIRST_TABLES = {
  company: "SELECT, INSERT, UPDATE",
  user: "SELECT, INSERT, UPDATE",
  session: "SELECT, INSERT, DELETE",
  customer: "SELECT, INSERT, UPDATE",
  price_item: "SELECT, INSERT, UPDATE",
  quote: "SELECT, INSERT, UPDATE",
  quote_version: "SELECT, INSERT, UPDATE",
  quote_line: "SELECT, INSERT, UPDATE, DELETE",
  attachment: "SELECT, INSERT, DELETE",
  public_link: "SELECT, INSERT, UPDATE",
  acceptance: "SELECT, INSERT",
  event: "SELECT, INSERT",
} as const;

/** Column shared by every table. Filled from the transaction, never by the caller. */
const TENANT_COLUMN = `tenant_id uuid NOT NULL DEFAULT ${CURRENT_TENANT}`;
const TENANT_REFERENCE = `${TENANT_COLUMN} REFERENCES company (tenant_id)`;

/** What every table needs so that the database itself keeps companies apart. */
function isolate(tables: Readonly<Record<string, string>>): string {
  return Object.entries(tables)
    .map(
      // Without a tenant the setting is empty, the comparison is null and no row matches.
      ([table, privileges]) => `
        ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;
        ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY;
        CREATE POLICY tenant_isolation ON "${table}"
          USING (tenant_id = ${CURRENT_TENANT}) WITH CHECK (tenant_id = ${CURRENT_TENANT});
        GRANT ${privileges} ON "${table}" TO ${APP_ROLE};`,
    )
    .join("\n");
}

export const migrations: readonly Migration[] = [
  {
    id: "0001_foundation",
    sql: `
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${APP_ROLE}') THEN
          CREATE ROLE ${APP_ROLE} NOLOGIN NOBYPASSRLS;
          -- An owner that is not a superuser may only switch to roles granted to it.
          GRANT ${APP_ROLE} TO CURRENT_USER;
        END IF;
      END $$;

      CREATE TABLE company (
        ${TENANT_COLUMN} PRIMARY KEY,
        name text NOT NULL,
        locale text NOT NULL CHECK (locale IN ('en', 'es')),
        time_zone text NOT NULL,
        validity_days integer NOT NULL CHECK (validity_days BETWEEN 1 AND 365),
        taxes jsonb NOT NULL,
        deposit jsonb,
        next_quote_number integer NOT NULL DEFAULT 1,
        revision integer NOT NULL DEFAULT 1
      );

      CREATE TABLE "user" (
        ${TENANT_REFERENCE},
        id uuid NOT NULL,
        name text NOT NULL,
        role text NOT NULL CHECK (role IN ('owner', 'employee')),
        active boolean NOT NULL DEFAULT true,
        PRIMARY KEY (tenant_id, id)
      );

      CREATE TABLE session (
        ${TENANT_REFERENCE},
        token_hash text NOT NULL,
        user_id uuid NOT NULL,
        expires_at timestamptz NOT NULL,
        PRIMARY KEY (tenant_id, token_hash),
        FOREIGN KEY (tenant_id, user_id) REFERENCES "user" (tenant_id, id)
      );

      CREATE TABLE customer (
        ${TENANT_REFERENCE},
        id uuid NOT NULL,
        name text NOT NULL,
        email text,
        phone text,
        address text NOT NULL,
        notes text NOT NULL,
        search_text text NOT NULL,
        archived boolean NOT NULL DEFAULT false,
        revision integer NOT NULL DEFAULT 1,
        PRIMARY KEY (tenant_id, id)
      );

      CREATE TABLE price_item (
        ${TENANT_REFERENCE},
        id uuid NOT NULL,
        name text NOT NULL,
        description text NOT NULL,
        category text NOT NULL,
        unit text NOT NULL,
        unit_price_cents bigint NOT NULL CHECK (unit_price_cents BETWEEN 0 AND ${MAX_INTEGER}),
        unit_cost_cents bigint CHECK (unit_cost_cents BETWEEN 0 AND ${MAX_INTEGER}),
        unique_key text NOT NULL,
        search_text text NOT NULL,
        archived boolean NOT NULL DEFAULT false,
        revision integer NOT NULL DEFAULT 1,
        PRIMARY KEY (tenant_id, id)
      );
      CREATE UNIQUE INDEX price_item_active_name
        ON price_item (tenant_id, unique_key) WHERE NOT archived;

      CREATE TABLE quote (
        ${TENANT_REFERENCE},
        id uuid NOT NULL,
        number integer NOT NULL,
        status text NOT NULL
          CHECK (status IN ('draft', 'sent', 'viewed', 'accepted', 'declined', 'expired')),
        current_version integer NOT NULL CHECK (current_version > 0),
        revision integer NOT NULL DEFAULT 1,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL,
        PRIMARY KEY (tenant_id, id),
        UNIQUE (tenant_id, number)
      );

      CREATE TABLE quote_version (
        ${TENANT_REFERENCE},
        quote_id uuid NOT NULL,
        version integer NOT NULL,
        customer_id uuid NOT NULL,
        title text NOT NULL,
        notes text NOT NULL,
        private_notes text NOT NULL,
        validity_days integer NOT NULL,
        discount jsonb,
        taxes jsonb NOT NULL,
        deposit jsonb,
        total_cents bigint NOT NULL,
        search_text text NOT NULL,
        sent_at timestamptz,
        valid_until date,
        -- Company and customer as they were when the version was sent.
        sent_parties jsonb,
        PRIMARY KEY (tenant_id, quote_id, version),
        FOREIGN KEY (tenant_id, quote_id) REFERENCES quote (tenant_id, id),
        FOREIGN KEY (tenant_id, customer_id) REFERENCES customer (tenant_id, id),
        CHECK ((sent_at IS NULL) = (valid_until IS NULL)),
        CHECK ((sent_at IS NULL) = (sent_parties IS NULL))
      );
      CREATE INDEX quote_version_customer ON quote_version (tenant_id, customer_id);

      CREATE TABLE quote_line (
        ${TENANT_REFERENCE},
        quote_id uuid NOT NULL,
        version integer NOT NULL,
        id uuid NOT NULL,
        position integer NOT NULL,
        price_item_id uuid,
        description text NOT NULL,
        unit text NOT NULL,
        quantity_thousandths bigint NOT NULL
          CHECK (quantity_thousandths BETWEEN 0 AND ${MAX_INTEGER}),
        unit_price_cents bigint CHECK (unit_price_cents BETWEEN 0 AND ${MAX_INTEGER}),
        unit_cost_cents bigint CHECK (unit_cost_cents BETWEEN 0 AND ${MAX_INTEGER}),
        PRIMARY KEY (tenant_id, quote_id, version, id),
        FOREIGN KEY (tenant_id, quote_id, version)
          REFERENCES quote_version (tenant_id, quote_id, version),
        FOREIGN KEY (tenant_id, price_item_id) REFERENCES price_item (tenant_id, id)
      );

      CREATE TABLE attachment (
        ${TENANT_REFERENCE},
        id uuid NOT NULL,
        quote_id uuid NOT NULL,
        file_name text NOT NULL,
        content_type text NOT NULL,
        byte_size bigint NOT NULL CHECK (byte_size >= 0),
        storage_key text NOT NULL,
        created_at timestamptz NOT NULL,
        PRIMARY KEY (tenant_id, id),
        FOREIGN KEY (tenant_id, quote_id) REFERENCES quote (tenant_id, id)
      );
      CREATE INDEX attachment_quote ON attachment (tenant_id, quote_id);

      CREATE TABLE public_link (
        ${TENANT_REFERENCE},
        id uuid NOT NULL,
        quote_id uuid NOT NULL,
        version integer NOT NULL,
        token_hash text NOT NULL,
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz,
        PRIMARY KEY (tenant_id, id),
        UNIQUE (tenant_id, token_hash),
        FOREIGN KEY (tenant_id, quote_id, version)
          REFERENCES quote_version (tenant_id, quote_id, version)
      );

      -- A quote is accepted at most once, and always in one exact version.
      CREATE TABLE acceptance (
        ${TENANT_REFERENCE},
        quote_id uuid NOT NULL,
        version integer NOT NULL,
        signer_name text NOT NULL,
        accepted_at timestamptz NOT NULL,
        PRIMARY KEY (tenant_id, quote_id),
        FOREIGN KEY (tenant_id, quote_id, version)
          REFERENCES quote_version (tenant_id, quote_id, version)
      );

      CREATE TABLE event (
        ${TENANT_REFERENCE},
        sequence bigint GENERATED ALWAYS AS IDENTITY,
        quote_id uuid NOT NULL,
        version integer NOT NULL,
        type text NOT NULL,
        -- Null when the customer or the system did it.
        user_id uuid,
        occurred_at timestamptz NOT NULL,
        PRIMARY KEY (tenant_id, sequence),
        FOREIGN KEY (tenant_id, quote_id) REFERENCES quote (tenant_id, id),
        FOREIGN KEY (tenant_id, user_id) REFERENCES "user" (tenant_id, id)
      );
      CREATE INDEX event_quote ON event (tenant_id, quote_id, sequence);

      -- A sent version is frozen, whatever the application code does.
      CREATE FUNCTION refuse_frozen_version() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.sent_at IS NOT NULL THEN
          RAISE EXCEPTION 'A sent quote version cannot be changed';
        END IF;
        RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
      END $$;
      CREATE TRIGGER frozen_version BEFORE UPDATE OR DELETE ON quote_version
        FOR EACH ROW EXECUTE FUNCTION refuse_frozen_version();

      CREATE FUNCTION refuse_frozen_line() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP <> 'INSERT' AND EXISTS (
          SELECT FROM quote_version v WHERE v.sent_at IS NOT NULL
            AND (v.tenant_id, v.quote_id, v.version) = (OLD.tenant_id, OLD.quote_id, OLD.version)
        ) THEN
          RAISE EXCEPTION 'A sent quote version cannot be changed';
        END IF;
        IF TG_OP <> 'DELETE' AND EXISTS (
          SELECT FROM quote_version v WHERE v.sent_at IS NOT NULL
            AND (v.tenant_id, v.quote_id, v.version) = (NEW.tenant_id, NEW.quote_id, NEW.version)
        ) THEN
          RAISE EXCEPTION 'A sent quote version cannot be changed';
        END IF;
        RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
      END $$;
      CREATE TRIGGER frozen_line BEFORE INSERT OR UPDATE OR DELETE ON quote_line
        FOR EACH ROW EXECUTE FUNCTION refuse_frozen_line();

      ${isolate(FIRST_TABLES)}
    `,
  },
  {
    // The logo's bytes live in file storage. This says whether there is one, and of which type.
    id: "0002_company_logo",
    sql: "ALTER TABLE company ADD COLUMN logo_type text;",
  },
  {
    id: "0003_ai_drafts",
    sql: `
      -- Why the assistant proposed a line, and what a person still has to confirm.
      ALTER TABLE quote_line ADD COLUMN reason text;
      ALTER TABLE quote_line ADD COLUMN quantity_check text
        CHECK (quantity_check IN ('missing', 'not_stated', 'unusual', 'repeated'));

      -- One row per call to a model, written before the call so that its cost is reserved.
      CREATE TABLE ai_call (
        ${TENANT_REFERENCE},
        id uuid NOT NULL,
        quote_id uuid NOT NULL,
        user_id uuid NOT NULL,
        model text NOT NULL,
        status text NOT NULL CHECK (status IN ('started', 'succeeded', 'failed')),
        input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
        output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
        -- Millionths of a dollar. While the call runs, the most it can cost.
        cost_micros bigint NOT NULL CHECK (cost_micros BETWEEN 0 AND ${MAX_INTEGER}),
        -- What was answered, so that a repeated request gets the same answer.
        result jsonb,
        started_at timestamptz NOT NULL,
        finished_at timestamptz,
        PRIMARY KEY (tenant_id, id),
        FOREIGN KEY (tenant_id, quote_id) REFERENCES quote (tenant_id, id),
        FOREIGN KEY (tenant_id, user_id) REFERENCES "user" (tenant_id, id),
        CHECK ((status = 'started') = (finished_at IS NULL))
      );
      CREATE INDEX ai_call_started ON ai_call (tenant_id, started_at);

      ${isolate({ ai_call: "SELECT, INSERT, UPDATE" })}
    `,
  },
  {
    id: "0004_customer_answers",
    // Rows written before this migration keep nulls in the new columns: what was
    // sent is frozen, so the new checks only apply to new rows (NOT VALID).
    sql: `
      ALTER TABLE company ADD COLUMN logo_key text;
      ALTER TABLE quote_line ADD COLUMN optional boolean NOT NULL DEFAULT false;

      -- The language of the document, and the hash of everything the customer was offered.
      ALTER TABLE quote_version ADD COLUMN locale text CHECK (locale IN ('en', 'es'));
      ALTER TABLE quote_version ADD COLUMN fingerprint text;
      ALTER TABLE quote_version ADD CONSTRAINT sent_with_fingerprint
        CHECK (sent_at IS NULL OR (fingerprint IS NOT NULL AND locale IS NOT NULL)) NOT VALID;

      ALTER TABLE public_link ADD COLUMN created_at timestamptz;

      -- What exactly was accepted, and how the customer signed: typed, drawn or both.
      ALTER TABLE acceptance ALTER COLUMN signer_name DROP NOT NULL;
      ALTER TABLE acceptance ADD COLUMN signature jsonb;
      ALTER TABLE acceptance ADD COLUMN chosen_line_ids jsonb NOT NULL DEFAULT '[]';
      ALTER TABLE acceptance ADD COLUMN total_cents bigint;
      ALTER TABLE acceptance ADD COLUMN fingerprint text;
      ALTER TABLE acceptance ADD CONSTRAINT has_signer CHECK (signer_name IS NOT NULL OR signature IS NOT NULL);
      ALTER TABLE acceptance ADD CONSTRAINT complete_record
        CHECK (total_cents IS NOT NULL AND fingerprint IS NOT NULL) NOT VALID;

      -- An acceptance can only name a version that was sent, by the fingerprint it was sent with.
      CREATE FUNCTION check_acceptance() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NOT EXISTS (
          SELECT FROM quote_version v WHERE v.sent_at IS NOT NULL
            AND (v.tenant_id, v.quote_id, v.version) = (NEW.tenant_id, NEW.quote_id, NEW.version)
            AND coalesce(v.fingerprint, NEW.fingerprint) = NEW.fingerprint
        ) THEN
          RAISE EXCEPTION 'The acceptance does not match the version that was sent';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER matching_acceptance BEFORE INSERT ON acceptance
        FOR EACH ROW EXECUTE FUNCTION check_acceptance();

      -- Why the customer declined.
      ALTER TABLE event ADD COLUMN note text;

      CREATE TABLE question (
        ${TENANT_REFERENCE},
        id uuid NOT NULL,
        quote_id uuid NOT NULL,
        version integer NOT NULL,
        text text NOT NULL,
        asked_at timestamptz NOT NULL,
        answer text,
        answered_at timestamptz,
        answered_by uuid,
        PRIMARY KEY (tenant_id, id),
        FOREIGN KEY (tenant_id, quote_id, version)
          REFERENCES quote_version (tenant_id, quote_id, version),
        FOREIGN KEY (tenant_id, answered_by) REFERENCES "user" (tenant_id, id),
        CHECK ((answer IS NULL) = (answered_at IS NULL))
      );
      CREATE INDEX question_quote ON question (tenant_id, quote_id, asked_at);

      -- Emails to send. Written in the same transaction as what they are about.
      CREATE TABLE mail (
        ${TENANT_REFERENCE},
        id uuid NOT NULL,
        quote_id uuid NOT NULL,
        version integer NOT NULL,
        kind text NOT NULL CHECK (kind IN ('quote', 'reminder', 'answer')),
        -- Which question an answer is about.
        question_id uuid,
        recipient text NOT NULL,
        -- Calendar date in the company's time zone.
        due_on date NOT NULL,
        status text NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'sending', 'sent', 'cancelled', 'failed')),
        attempts integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL,
        -- When it was last tried, sent or cancelled.
        updated_at timestamptz NOT NULL,
        -- Only the demo mailbox keeps what was written. A real one holds a working link.
        subject text,
        body text,
        PRIMARY KEY (tenant_id, id),
        UNIQUE NULLS NOT DISTINCT (tenant_id, quote_id, version, kind, question_id),
        FOREIGN KEY (tenant_id, quote_id, version)
          REFERENCES quote_version (tenant_id, quote_id, version),
        FOREIGN KEY (tenant_id, question_id) REFERENCES question (tenant_id, id)
      );
      CREATE INDEX mail_waiting ON mail (tenant_id, due_on) WHERE status IN ('pending', 'sending');

      ${isolate({ question: "SELECT, INSERT, UPDATE", mail: "SELECT, INSERT, UPDATE" })}

      -- Scheduled work goes company by company, and only the owner of the tables may list them.
      CREATE POLICY company_directory ON company FOR SELECT TO CURRENT_USER USING (true);
    `,
  },
  {
    id: "0005_sign_in",
    sql: `
      -- Who can sign in to a real install. The demo's users have neither.
      ALTER TABLE "user" ADD COLUMN email text, ADD COLUMN password_hash text;
      ALTER TABLE "user" ADD CONSTRAINT user_sign_in CHECK ((email IS NULL) = (password_hash IS NULL));
      -- One person per address in a company. Addresses are stored in lower case.
      CREATE UNIQUE INDEX user_email ON "user" (tenant_id, email);
    `,
  },
  {
    id: "0006_currency",
    sql: `
      -- Until now every company quoted in US dollars.
      ALTER TABLE company ADD COLUMN currency text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$');
    `,
  },
];

const appliedRowsSchema = z.array(z.object({ id: z.string() }));

/**
 * Applies pending migrations in order, all or none. Safe to run on every start
 * and from several processes or tabs at once: they take turns.
 */
export async function migrate(database: Database): Promise<void> {
  await database.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('ai-quotes-migrations'))");
    await tx.query("CREATE TABLE IF NOT EXISTS schema_migration (id text PRIMARY KEY)");
    const rows = appliedRowsSchema.parse(await tx.query("SELECT id FROM schema_migration"));
    const applied = new Set(rows.map((row) => row.id));
    const known = new Set(migrations.map((migration) => migration.id));
    // Running over a newer schema could write data the newer app does not expect.
    if ([...applied].some((id) => !known.has(id))) throw new NewerDatabaseError();
    for (const migration of migrations) {
      if (applied.has(migration.id)) continue;
      await tx.executeScript(migration.sql);
      await tx.query("INSERT INTO schema_migration (id) VALUES ($1)", [migration.id]);
    }
  });
}

/** Thrown when the database was last used by a newer version of the app. */
export class NewerDatabaseError extends Error {
  constructor() {
    super("This database was written by a newer version of the app.");
    this.name = "NewerDatabaseError";
  }
}
