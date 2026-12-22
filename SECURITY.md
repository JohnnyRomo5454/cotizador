# Security

This is a demonstration project. It contains invented data only and is not
offered as a hosted service.

## Reporting a problem

Please do not publish details of a vulnerability in an issue. Open an issue that
says only that you have a security report, and we will agree on a private way to
receive it.

A useful report includes the affected file or route, the steps to reproduce it
and what an attacker could gain.

## What the code guarantees today

Each point is covered by an automated test.

- Every database statement made for a request runs under a role restricted by
  row-level security and tied to one company.
- Reading, changing or writing another company's rows is refused by the database
  itself, not only by the application.
- Requests that are not tied to a company are refused.
- Unexpected failures return a generic message, without technical details.

## Current limits

There is no sign-in yet. The Node server therefore refuses every company route.
