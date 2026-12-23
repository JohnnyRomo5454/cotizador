# Portfolio

Texts to present this project. They promise the same as the [README](../README.md), whose points are backed by [tests](evidence.md).

## Upwork

**Title:** AI quoting app for contractors: from voice notes to an accepted quote

**Role:** Design and full-stack development

**Description:**

> Contractors lose jobs because quotes go out late, and a chatbot that makes up prices is worse than no help. I built an app where the AI only drafts: it reads notes, typed or dictated, and picks items from the contractor's own price list. Code does every sum, and anything the notes do not say is asked, never guessed.
>
> The contractor reviews the draft and sends a link. The customer opens it on a phone with no account, ticks optional items, signs with a typed or drawn name, and both sides keep the same PDF.
>
> What I took care of:
> - Prices never come from the AI, even if the notes try to trick it.
> - A sent quote cannot change. The acceptance keeps the exact version and total.
> - Each company's data is separated inside PostgreSQL, not only in the code.
> - A double click or a repeated request counts once.
> - English and Spanish, phone first, usable with the keyboard alone.
>
> The demo runs entirely in your browser with invented data. Its assistant follows fixed rules, so it costs nothing to try. The adapter for Claude is written and tested with sample responses; connecting it to your account is the first step of a real project.

**Skills:** TypeScript, React, Node.js, PostgreSQL, Claude API, Playwright

**Links:** the live demo, this repository and `[UPWORK_LINK]`.

**Pictures, in this order:** `assistant-phone.png`, `draft-phone.png`, `customer-phone.png`, `editor-desktop.png`, all in [`docs/images`](images).

## One-minute video

Record the live demo at phone size, starting from "Reset demo". Use the guided tour's draft, "Guest room". About 130 words of voice.

| Time | On screen | Voice |
|---|---|---|
| 0:00 | The list of quotes on a phone | "Contractors see the job in the afternoon and write the quote at night. By then, someone else has already sent theirs." |
| 0:08 | Price list, scrolling | "This app starts from the contractor's own price list." |
| 0:13 | Open "Guest room" and type "Paint a 12x15 bedroom with 8 foot walls. Install baseboard. Paint the doors." Press "Prepare a draft" | "Say what the job needs, and the assistant finds the matching items. The prices come from the list and the math from code. The AI never sets a price." |
| 0:27 | The line for the doors, marked "To confirm". Write 2 | "It was not told how many doors, so it asks. Until that is answered, the quote cannot be sent." |
| 0:36 | "Send to the customer", then "Open as the customer" | "The contractor approves, and the customer gets a link. No account needed." |
| 0:43 | Draw a name and accept. Show the PDF | "They sign on their phone, and both sides keep the same PDF of that exact version." |
| 0:52 | The first screen, with the accepted total | "This demo runs in your browser with invented data and a simple rule-based assistant. If you want this for your business, let's talk." |
| 1:00 | `[UPWORK_LINK]` | |
