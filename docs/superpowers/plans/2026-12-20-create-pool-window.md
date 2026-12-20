# Create-pool window in two steps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The create-pool window asks the pool type on one screen and only that type's questions on a second, with no season label, the address shown as a finished link, and switched-off types shown as Coming soon.

**Architecture:** One pure module holds the type cards, their words and link prefixes (`lib/pools/pool-type-choices.ts`). The dialog keeps its submit code unchanged except for the season label; its screen splits into a type step and a details step, with the link field and the Squares choices as their own components under `components/pools/create-pool/`.

**Tech Stack:** Next.js App Router, React Hook Form + Zod, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-20-create-pool-window-design.md`

## Global Constraints

- What a new pool is made of does not change: the same inserts, values and statuses as today, except `season_label` is no longer sent.
- Works at 375px; touch targets at least 44px; `DESIGN.md` tokens; no money words (`no-money-wording.test.ts`); no plain `<select>`.
- Card order: available types first in the order Squares, Bowl Buster, NFL Desperation, Golf, March Madness blind draw; Coming soon types after, same order.
- The taken-link message: `Someone already uses this link. Try another.`

## Review Focus

1. Commissioner presses `Change`, edits the link, then edits the name: their link stays.
2. A name with no letters or numbers leaves the link empty: Bowl Buster says to add a link instead of failing; the others create with no link, as today.
3. Back, then another type: the link prefix and help line follow the new type, and Squares answers never reach another type's insert.
4. Closing the window midway and opening it again: step 1, empty fields.
5. A 375px-wide phone: no sideways scrolling, cards one across.

---

### Task 1: The type cards

**Files:**
- Create: `frontend/src/lib/pools/pool-type-choices.ts`, test `frontend/src/lib/pools/__tests__/pool-type-choices.test.ts`

**Interfaces:**
- Produces: `type CreatablePoolType = 'squares' | 'bowl_buster' | 'nfl_desperation' | 'golf' | 'march_madness'`; `poolTypeCards(enabled: PoolTypes): { type: CreatablePoolType; name: string; line: string; available: boolean }[]`; `linkPrefix(type): string | null` (`/view/`, `/bowls/`, `/desperation/`, `/view/mm/`, golf `null`); `linkHelp(type): string`; `namePlaceholder(type, squaresEventType, year: number): string`.

- [ ] Tests: with `{ squares, bowl_buster, nfl_desperation: true, golf, march_madness: false }` the names in order are `Squares, Bowl Buster, NFL Desperation, Golf, March Madness blind draw` and `available` is `[true, true, true, false, false]`; with Bowl Buster off it moves after the available ones; `namePlaceholder('bowl_buster', …, 2027)` contains `2027`; `linkPrefix('golf')` is `null`. Run, see them fail, write the module, see them pass.

### Task 2: The two steps

**Files:**
- Modify: `frontend/src/components/pools/create-pool-button.tsx`; create `frontend/src/components/pools/create-pool/type-step.tsx`, `pool-link-field.tsx`, `squares-options.tsx`
- Modify: `frontend/src/lib/form-schemas.ts` (drop `seasonLabel`; link messages in plain words), `frontend/src/lib/__tests__/form-schemas.test.ts`
- Test: `frontend/src/components/pools/__tests__/create-pool-button.test.tsx`

- [ ] Update the test helper: open, press the type's card (Squares included), then fill step 2. Existing tests keep their assertions.
- [ ] New tests: a Coming soon card is disabled and says `Coming soon`; pressing a card shows its name as the title and a `Back` button that returns to the cards; the window shows no `Season` and no `Reverse Scoring`; the pools insert has no `season_label` and the sq_pools insert still has `"reverse_scoring":true`; the link reads `<host>/bowls/test-pool` after typing `Test Pool`; Review Focus 1 to 4 each as a test. Run, see them fail.
- [ ] Build: step state `'type' | 'details'`; `linkEdited` stops the name from refilling the link; reset both on close. The link shows as text with `Change`; `Change` opens the edit box labeled `Link for players`. Squares: `Which games?` cards and, for one game, the game name, teams and `How winners are picked`. Run, see them pass.

### Task 3: Words elsewhere, look and checks

- [ ] Site Settings names the blind draw `March Madness blind draw` if it says just `March Madness` there.
- [ ] Look at it in a throwaway preview page at 1280, 768 and 375 wide; delete the page and `.next` after.
- [ ] Full test run, `tsc`, eslint on changed files, `next build`; a note in `CLAUDE.md`.
