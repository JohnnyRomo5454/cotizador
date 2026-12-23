import { ConfigError, readConfig } from "./config.ts";
import { kindOf, startInstall, type Log } from "./install.ts";

const log: Log = {
  info: (message) => {
    console.log(message);
  },
  error: (message) => {
    console.error(message);
  },
};

try {
  const server = await startInstall(readConfig(process.env), log);
  log.info(`AI Quotes listening on ${server.origin}`);
  const stop = () => {
    void server.close().then(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
} catch (error) {
  // A missing setting is for whoever installs; anything else only says what kind of failure it was.
  log.error(error instanceof ConfigError ? error.message : `The server could not start: ${kindOf(error)}`);
  process.exit(1);
}
