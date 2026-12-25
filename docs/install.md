# Installing for one business

This puts the app and its database on one machine with Docker. It is a different thing from the public demo, which runs inside the visitor's browser and keeps nothing on any server.

You need:

- A Linux server with Docker and Docker Compose.
- A domain name, and a reverse proxy that serves it over HTTPS (Caddy, nginx or the one your host provides). The app only listens on the machine itself, port 8787.
- Optional: a [Resend](https://resend.com) account and a verified domain, to send quotes by email. Without it, you copy each link and send it yourself.
- Optional: an Anthropic API key, for the assistant that drafts quotes. Without it, quotes are written by hand.

## Start

Create a file named `.env` next to `compose.yaml`:

```sh
# Database passwords. Letters and digits only, because one goes into an address:
# openssl rand -hex 24
POSTGRES_PASSWORD=
APP_DB_PASSWORD=

# The address customers open, without a slash at the end.
PUBLIC_URL=https://quotes.example.test

# If your proxy sends x-forwarded-for, say so: wrong links and passwords are then
# limited per visitor instead of all together.
CLIENT_ADDRESS_HEADER=x-forwarded-for

# Email, both or neither.
RESEND_API_KEY=
MAIL_FROM=

# Assistant: with a key, the model and its prices in dollars per million tokens.
ANTHROPIC_API_KEY=
AI_MODEL=
AI_PRICE_INPUT=
AI_PRICE_OUTPUT=
```

Then:

```sh
docker compose up -d --build --wait
```

The database is created and brought up to date on start. If a required setting is missing, the app does not start and `docker compose logs app` names it.

Set `CLIENT_ADDRESS_HEADER` only when a proxy really is in front: without one, anybody can write that header.

## Create the company and the people

The password is read from the `SETUP_PASSWORD` variable, so it stays out of the shell history. It needs 12 characters or more.

```sh
read -rs SETUP_PASSWORD && export SETUP_PASSWORD

docker compose exec -e SETUP_PASSWORD app node apps/server/src/setup-cli.ts \
  create-company --name "Your Company" --time-zone America/Chicago --locale en \
  --owner "Your Name" --email you@example.test
```

It quotes in US dollars. Add `--currency CAD`, `MXN`, `EUR` or [another](../packages/domain/src/currency.ts) to use a different one; the owner can also change it in Settings until the first quote.

| Command | What it does |
|---|---|
| `add-user --role employee --owner "Name" --email …` | Adds a person. `--role owner` or `employee` |
| `set-password --email …` | Gives a new password to somebody who forgot theirs, and closes their sessions. Whoever knows theirs changes it in Settings |
| `turn-off --email …` | That person can no longer sign in. `add-user` with the same email lets them back in |

Run `unset SETUP_PASSWORD` when you finish.

## Back up

Two things hold data: the database, and the folder with photos, logos and signatures. Copy the database first, so that every file it mentions is already there.

```sh
docker compose exec -T db pg_dump --username postgres --format=custom ai_quotes > ai-quotes.dump
docker compose exec -T app tar -C /data/files -cf - . > ai-quotes-files.tar
```

The dump is made by the `postgres` superuser on purpose: any other user is stopped by row-level security and cannot read every company. Keep both files somewhere else than this machine. Run the two commands every day, for example from `cron`, and try a restore before you need one.

## Restore

On a machine with the same `compose.yaml` and `.env`, and no data yet:

```sh
docker compose up -d --wait db
docker compose exec -T db pg_restore --username postgres --dbname ai_quotes --exit-on-error < ai-quotes.dump
docker compose run --rm -T app tar -C /data/files -xf - < ai-quotes-files.tar
docker compose up -d --build --wait
```

## Update

Back up first. Then:

```sh
git pull
docker compose up -d --build --wait
```

A version of the app refuses to start on a database written by a newer one.

## Without Docker

Node 22.18 or later and PostgreSQL 16 or later.

```sh
npm ci
npm run build
npm run setup -- create-company --name "Your Company" --time-zone America/Chicago --owner "Your Name" --email you@example.test
npm start
```

The settings go in `.env`; [`.env.example`](../.env.example) describes each one. `DATABASE_URL`, `FILES_DIR` and `PUBLIC_URL` are required.

The user in `DATABASE_URL` must own its database and must **not** be a superuser, because superusers skip row-level security. It needs `CREATEROLE` the first time, to create the role requests run as. [`deploy/postgres-init.sh`](../deploy/postgres-init.sh) shows the statements.

## Before you go live

The email and assistant adapters are tested with sample responses written from the official SDKs and documentation. Connect your accounts, then prepare a draft and send yourself a test quote before relying on them.
