# Status strip and local times: build order

Spec: `docs/superpowers/specs/2026-12-17-pool-status-strip-and-times-design.md`. Built in one session, tests first.

1. `lib/pools/pool-step.ts`: `PoolStep`, `STEP_LABEL`, one function per type. `loadPoolTags` becomes `loadPoolSteps`;
   `PoolStatusTag` takes a step. Dashboard, organization page and pool cards switch over.
2. `lib/desperation/playoff.ts` `seasonOver`; `pool_status: 'completed'` in the Desperation settings route.
3. Golf: `computeGolfPoolStatus` keeps `completed`, never sets it; the sync route imports it instead of its copy.
4. `lib/pools/status-view.ts`: what the strip says and offers, per type (pure).
5. `components/pools/pool-status-strip.tsx` and `status-actions.ts`: steps, lines, button, dialog, archive.
   Wire into the pool page; take the old buttons out of their cards.
6. `lib/display-time.ts`, `components/ui/local-time.tsx`; switch Bowl Buster, Desperation and Squares screens, then
   emails and preview images, then the plain dates on the member and organization pages.
7. Whole suite, types, lint, build; every pool page at 1280 and 375; notes in `CLAUDE.md`.

## Review focus
- A double tap on a strip button sends one request; a failed one says why and leaves the pool as it was.
- Desperation cannot be finished early, by a stale tab or by someone who is not its commissioner.
- A finished Desperation pool still opens every private link and still re-sends a lost one.
- The Desperation lock stays noon Central, in both halves of the year.
- A Pacific viewer sees a late game under the right day, and a game with no time under ESPN's date.
- No page logs a server/browser mismatch, in any zone.
