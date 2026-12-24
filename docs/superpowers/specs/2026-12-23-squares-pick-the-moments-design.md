# One-game Squares: pick which moments have a winner

Approved in chat by Brandon, 2026-12-23. One-game pools only; pools of many games are unchanged.

## What and why

A one-game pool could be scored three ways: after every quarter, on every score, or both. It could not
be "just the final" or "half and final". The question becomes the moments themselves:

    When is a winner picked?
    [ Q1 ] [ Half ] [ Q3 ] [ Final ✓ ]
    [ ] Also every time the score changes

- All four quarters start on, as before.
- **Final always counts** and cannot be turned off, so a pool always has a winner.
- The same control is on Settings (`Rules for this pool`) and can be changed until the game starts,
  like reversed digits. Before this the choice was fixed when the pool was made.
- The score window asks only for the moments picked; the game cards (commissioner and public) show only those.

## Approaches

1. **Picked: `sq_pools.win_moments` beside the existing `scoring_mode`.** The three modes stay, so the
   score sheet, the saved winners and the score log work as they do; the moments say which quarters
   count. Only final with every score is the old "every score" mode, any quarter with every score is
   the old "both".
2. A new mode name for each combination: sixteen names, and every reader of `scoring_mode` changes.
3. Reuse the unused `q1_payout`… columns as switches: no new column, but they mean something else.

## The one rule

`lib/squares/win-moments.ts`: `winMoments(row)` (what counts, in game order; throws if the column was
not read), `scoringModeFor(moments, everyScore)`, `momentsInWords`. Nothing else reads `win_moments`.

## Database

`win_moments text[] not null default '{q1,halftime,q3,final}'`, checked: only those four, and always
`final`. Existing pools keep their rules: the default is all four quarters, and an every-score pool
has only its final whatever is stored. The guard on `sq_pools` refuses a change of `scoring_mode` or
`win_moments` once a game has started or has a winner. The change history records both columns.
The column goes in before the code.

## Out of scope

Pools of many games (each game has its final, and halftime on some), and ESPN scores for one game.
