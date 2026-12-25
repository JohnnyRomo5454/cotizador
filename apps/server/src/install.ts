/** Puts a whole install together: database, files, email, assistant, API and web app. */
import { mkdir } from "node:fs/promises";
import { demoMailer, memoryFileStorage, type FileStorage } from "@ai-quotes/adapters";
import { diskFileStorage } from "@ai-quotes/adapters/disk";
import { renderQuotePdf } from "@ai-quotes/adapters/pdf";
import { resendMailer } from "@ai-quotes/adapters/resend";
import { demoModel } from "@ai-quotes/ai";
import { claudeModel } from "@ai-quotes/ai/claude";
import { createApp, runDueWork, type AppDependencies } from "@ai-quotes/api";
import { createTenantDatabase, DEMO_TENANT_ID, listTenantIds, migrate, openPglite, seedDemo, type Database } from "@ai-quotes/db";
import { openPostgres } from "@ai-quotes/db/postgres";
import type { Config } from "./config.ts";
import { requestLimit, withSecurityHeaders } from "./guard.ts";
import { startServer, type RunningServer } from "./server.ts";
import { webFiles } from "./web-files.ts";

const DUE_WORK_EVERY_MS = 15 * 60_000;

export interface Log {
  info(message: string): void;
  error(message: string): void;
}

/** The kind of error, with the code that the database or the system gives it. Never its text: it can quote customer data. */
export const kindOf = (error: unknown): string => {
  if (!(error instanceof Error)) return typeof error;
  const code = "code" in error && typeof error.code === "string" && /^[A-Z0-9_]{3,40}$/.test(error.code) ? ` ${error.code}` : "";
  return error.name + code;
};

/** Opens the database of an install and brings it up to date. */
export async function openDatabase(config: Config, log: Log): Promise<Database> {
  if (config.storage.kind === "local") await mkdir(config.storage.dataDir, { recursive: true });
  const database =
    config.storage.kind === "postgres"
      ? openPostgres({
          connectionString: config.storage.url,
          onError: (error) => {
            log.error(`Database connection lost: ${kindOf(error)}`);
          },
        })
      : await openPglite(config.storage.dataDir);
  try {
    await migrate(database);
  } catch (error) {
    await database.close();
    throw error;
  }
  return database;
}

export async function startInstall(config: Config, log: Log): Promise<RunningServer> {
  // Checked before the database is touched, so a missing build changes nothing.
  const web = await webFiles(config.WEB_DIR);
  return serveInstall(config, await openDatabase(config, log), web, log);
}

/** Serves an install over an open database, which it closes when it stops. */
export async function serveInstall(
  config: Config,
  database: Database,
  web: Awaited<ReturnType<typeof webFiles>>,
  log: Log,
): Promise<RunningServer> {
  const tenants = createTenantDatabase(database);
  const now = () => new Date();
  const newId = () => crypto.randomUUID();
  if (config.DEMO_MODE) await seedDemo(tenants, { now: now(), newId });

  let files: FileStorage = memoryFileStorage();
  if (config.storage.kind === "postgres") {
    await mkdir(config.storage.filesDir, { recursive: true });
    files = diskFileStorage(config.storage.filesDir);
  }
  const model = config.liveAssistant !== null ? claudeModel(config.liveAssistant) : config.DEMO_MODE ? demoModel : null;
  const mail: AppDependencies["mail"] = config.DEMO_MODE
    ? { mailer: demoMailer, isDemo: true }
    : config.mail === null
      ? null
      : { mailer: resendMailer({ ...config.mail, fetch: (url, init) => fetch(url, init) }), isDemo: false };

  const deps: AppDependencies = {
    database: tenants,
    files,
    now,
    newId,
    randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
    demoTenantId: config.DEMO_MODE ? DEMO_TENANT_ID : null,
    ...(config.DEMO_MODE ? {} : { passwordSignIn: { companies: () => listTenantIds(database) } }),
    assistant: model === null ? null : { model, limits: config.aiLimits },
    renderPdf: renderQuotePdf,
    publicUrl: (token) => `${config.PUBLIC_URL}/#/q/${token}`,
    mail,
    onQuoteEvent: ({ type, quoteId, version }) => {
      log.info(`${type} ${quoteId} v${String(version)}`);
    },
    onUnexpectedError: (error) => {
      log.error(`Unexpected error: ${kindOf(error)}`);
    },
  };
  const app = createApp(deps);

  /** Closes expired quotes and sends reminders. A company that fails does not stop the others. */
  let working: Promise<void> | null = null;
  async function doDueWork(): Promise<void> {
    try {
      for (const tenantId of await listTenantIds(database)) {
        await runDueWork(deps, tenantId).catch(deps.onUnexpectedError);
      }
    } catch (error) {
      deps.onUnexpectedError(error);
    } finally {
      working = null;
    }
  }
  const schedule = () => {
    working ??= doDueWork();
  };

  const allowed = requestLimit(config.REQUESTS_PER_MINUTE, now);
  const https = config.PUBLIC_URL.startsWith("https://");
  const answer = async (request: Request, clientAddress: string): Promise<Response> => {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/")) {
      if (!allowed(clientAddress)) {
        const error = { code: "too_many_requests", message: "Too many requests. Please wait a minute and try again." };
        return Response.json({ error }, { status: 429, headers: { "retry-after": "60" } });
      }
      return app.fetch(request, { clientAddress });
    }
    return web(request) ?? new Response("Not found", { status: 404 });
  };

  const server = await startServer(async (request, address) => withSecurityHeaders(await answer(request, address), https), {
    host: config.HOST,
    port: config.PORT,
    addressHeader: config.CLIENT_ADDRESS_HEADER,
  }).catch(async (error: unknown) => {
    await database.close();
    throw error;
  });
  schedule();
  const timer = setInterval(schedule, DUE_WORK_EVERY_MS);

  return {
    origin: server.origin,
    close: async () => {
      clearInterval(timer);
      await server.close();
      await working;
      await database.close();
    },
  };
}
