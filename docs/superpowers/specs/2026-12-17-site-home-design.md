# Home page for the whole site

Approved by Brandon on 2026-12-17 from the clickable mockup (arrangement "What needs me").
Mockup source: `~/Documents/DEV/artifacts/site-home/`.

## Why

The super admin runs every pool on the site. `/dashboard` lists pool names and statuses and `/orgs`
lists three names. Neither says what to do next, what is coming up, or whether scores and emails work.

## Who sees it

Only a super admin, at `/dashboard`. Everyone else keeps the dashboard they have. For a super admin
the navigation says `Home`, the `Organizations` link is gone, and `/orgs` sends to `/dashboard`.
`/orgs/<id>` and everything under it stay.

## What is on it, in this order (one column on a phone)

1. **Needs you.** One list across every pool that is not archived, urgent lines first. Built from the same
   functions as each pool's Overview tab (`lib/pools/needs-you.ts`), so the two always agree. Each button opens
   the right tab, with the list already filtered (`/pools/<id>?tab=entries&show=unverified`).
   - New, home only: the squares numbers are not locked and the first game is under 48 hours away, or has started.
   - New, both places: a Desperation week whose last game kicked off over 24 hours ago and is not final.
   - Blind draw and golf: people waiting for a yes to join (`/pools/<id>/members`).
   - Urgent: numbers not locked, ESPN check failed, ESPN changed a game, emails that did not go out, a game or
     week that should be over with no final score.
2. **Coming up.** The next moment of each kind per pool, soonest first, at most six: the next game
   (Squares, Bowl Buster), the pick lock (Bowl Buster before it, Desperation), the next week's first game
   (Desperation). Times in the viewer's own zone.
3. **Pools**, by organization: admins, `People`, `New pool`; each pool with its step, one line of figures,
   what is next, who runs it, and `Manage` (public page, archive when finished, delete). Archived pools are folded away.
4. **Is it working?** Scores: when each pool was last checked with ESPN, and a problem when the last check failed.
   Emails: how many did not go out.

## Rules

- Nothing is stored. No database change.
- The loader (`lib/data/site-home.ts`) uses the service-role client, so the page checks `is_super_admin` first.
- It starts no ESPN sync and never reads a pick that is still hidden. No token or email address reaches the browser.
- A pool that cannot be read shows `Could not be read just now.` on its own row; the others still show.

## Approaches

- **Reuse the per-type functions with a light loader** (picked): same words and rules as the pool pages, few reads.
- Call each pool page's own loader: simplest, but Bowl Buster's reads the whole board and can start an ESPN sync.
- A summary table kept up to date by the database: fastest to read, but it can drift from the truth.

## Not in this build

People search, rename and move, change history (their own steps). The backup line (the Mac would have to
report in) and a count of failed checks (needs a column). The same page for commissioners.
