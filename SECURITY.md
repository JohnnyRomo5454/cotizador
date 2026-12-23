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
- Sent quotes, their history and their acceptances cannot be rewritten, not even by the application.
- Every route except the health check and the demo entry requires a session. Session tokens are stored only as hashes and expire.
- Employees never receive costs or margins.
- Every input is validated and limited in size.
- Only JPEG, PNG and WebP images are accepted, judged by their bytes and not by the declared type. SVG is refused.
- Pictures are stored without the location or other data the camera wrote in them.
- The AI model never receives prices, costs, internal ids or the company's lists of customers. Amounts of money in the notes are hidden from it.
- What a model answers cannot set a price, change a quote or its state, or name an item of another company, even if the notes or a photo tell it to.
- The assistant stops at each company's limit. The list of calls the owner sees does not show what the notes said.
- Only the owner changes the company logo.
- Unexpected failures return a generic message, without technical details.

## Current limits

There is no real sign-in yet. Outside the demo the Node server therefore refuses
every company route. `DEMO_MODE=true` lets anyone in without a password, so it
must never be used where real data is kept.

With a live model, the text of the job and its photos are sent to the provider of
the model. If the contractor writes a name or a phone number in the notes, it
goes too.
