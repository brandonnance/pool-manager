# A front page for players, and "Email me my links"

Approved by Brandon on 2026-12-17 ("Build it").

## Why

People who play without an account keep making one. Of the four on record in December 2026, three had already entered Bowl Buster and one was about to enter Desperation: they were trying to get back to their picks, not to find a pool. The site's address opened straight on the sign-in form, which says nothing to a player, so `Sign up` looked like the way in. Every email's footer is that address, and Bowl Buster's public page had no way to get a lost link back (Desperation's did).

## Goals

- Someone who lands on the site's address can get back to their picks without an account and without asking anyone.
- Someone new is told to use the link from whoever runs their pool.
- Commissioners still get to the sign-in form in one tap; anyone signed in goes straight to their dashboard, as before.

## Not goals

- No list of pools on the front page: pools are found by their link, and a list would show them to anyone.
- Squares keeps only names, so its players can only be told to use their link.
- Accounts that already exist are left alone.

## Approaches

1. **A notice** on the sign-in and sign-up pages. Smallest, but no help to someone who lost the email.
2. **A front page with `Email me my links`** (picked): helps both, and works for every pool they are in at once.
3. A public list of pools: refused, see above.

## What it does

- `/` signed out: two parts. `Playing in a pool?` (no account needed; the email box; new players use their link) and `Running a pool?` (`Sign in`, `Create an account`).
- `POST /api/my-links { email }`: always the same answer for a readable address, sent before anything is looked up (the lookup and the send run in `after()`), so neither the words nor the time taken says whether an address is in a pool. The links go only to that address, never to the browser.
- One email lists every Bowl Buster and Desperation pool the address is active in, archived pools left out. A turned-off private link is never sent.
- Repeats: nobody is emailed twice within 2 minutes (the stamp the pool already keeps for "link emailed", claimed before sending), 5 requests a day per address and 20 an hour per connection. A failed send puts the stamp back.
- The box also sits on the sign-up page (unless the person is following an invite link, which does need an account), in a `Lost your link?` window on the Bowl Buster public page, and on the dashboard of someone in no organization. The sign-in page gets one line pointing to it.

No database change.
