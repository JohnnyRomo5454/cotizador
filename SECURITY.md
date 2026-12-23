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

- Every database statement that reads or writes a company's data for a request
  runs under a role restricted by row-level security and tied to one company.
  Signing in first reads the list of company ids, and nothing else, without it.
- Reading, changing or writing another company's rows is refused by the database
  itself, not only by the application.
- Sent quotes, their history and their acceptances cannot be rewritten, not even by the application.
- Every route except the health check, signing in and the customer's page requires a session. Session tokens are stored only as hashes and expire after 12 hours.
- Passwords are stored only as salted PBKDF2-HMAC-SHA256 hashes. A wrong password and an unknown email get the same answer, and after 20 wrong tries in 15 minutes an address has to wait.
- A turned-off account cannot sign in.
- A real install has no demo entry and no demo mailbox, sends security headers including a content security policy, limits requests per address, and does not write addresses, keys or passwords to its log.
- Employees never receive costs or margins.
- The customer's page opens with a random link of 256 bits, stored only as a hash. A link that is wrong, expired, turned off or from another company gets the same answer.
- After 20 wrong links in 15 minutes, an address has to wait.
- A link shows one quote as it was sent. Costs, margins, private notes, photos and the contractor's other data are not in the answer.
- The server calculates the total that is accepted. A different total, or an item that is not optional in that quote, is refused.
- Only the owner can send a quote, make links or turn them off.
- Every input is validated and limited in size.
- Only JPEG, PNG and WebP images are accepted, judged by their bytes and not by the declared type. SVG is refused.
- Pictures are stored without the location or other data the camera wrote in them.
- The AI model never receives prices, costs, internal ids or the company's lists of customers. Amounts of money in the notes are hidden from it.
- What a model answers cannot set a price, change a quote or its state, or name an item of another company, even if the notes or a photo tell it to.
- The assistant stops at each company's limit. The list of calls the owner sees does not show what the notes said.
- Only the owner changes the company logo.
- Unexpected failures return a generic message, without technical details.

## Current limits

Whoever has a customer's link can read and answer that quote; there is no
password behind it. The link is written after the `#`, which browsers do not
send to the server, so it does not appear in access logs. The demo mailbox keeps
copies of emails with working links. It exists only in the demo.

Wrong links, wrong passwords and requests are counted in the memory of each
server process. Behind a proxy, set `CLIENT_ADDRESS_HEADER`; without it every
visitor would share one count.

After 100 wrong passwords in 15 minutes, from any addresses, an account has to
wait too. That slows down guessing from many places, and it also means that
somebody who insists can keep a person from signing in for a while.

The public demo is static files: the security headers above belong to a real
install, not to GitHub Pages.

Sign-in is email and password only. There is no second factor and no reset by
email: whoever runs the server changes a password with the setup command.

The app does not do HTTPS by itself: a proxy in front has to. `DEMO_MODE=true`
lets anyone in without a password, and it cannot be turned on together with
`DATABASE_URL`.

With a live model, the text of the job and its photos are sent to the provider of
the model. If the contractor writes a name or a phone number in the notes, it
goes too.
