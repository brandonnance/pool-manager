# NFL Desperation: season champion and the Week 18 playoff

Approved by Brandon on 2026-12-16. Needed before Week 17 locks (Sunday, January 3, 2027, noon Central).

## Why

Rules 12 to 16 (`NFL_Desperation.md`) end the season after Week 17 and start Week 18 from zero for the top 10. The site adds every finished week to the season total, so Week 18 would count in it.

## What people see

- **Until the last Week 17 game ends:** standings as today.
- **From then on** the Standings tab has two lists:
  1. **Week 18 playoff:** everyone in 10th place or better after Week 17, ties included, the champion too. All start at zero. While Week 18 is played each player shows what they can still score; places appear when its last game ends.
  2. **Final season standings:** Weeks 1 to 17, frozen, champion marked. Ties share it.
- **Everyone may still pick Week 18.** The Week 18 board lists the playoff players first, then a "Playing for fun" group. Picks made for fun change neither list. The Picks tab tells a player which group they are in.
- **The commissioner's page** shows the same two lists, and no Week 18 points until the week is over (commissioners play too).
- Hidden until the Sunday lock, as in every week: other players' picks, counts and points.

## Rules that needed a decision

- Everyone in the playoff scores zero: they all tie, and nobody is named the winner (Derek may still change this).
- Week 17 not finished (a postponed game): no champion and no playoff list until it is. Week 18 points still stay out of the season total.
- A disabled player is not in either list; the next player moves up.

## Goals, non-goals

The two lists follow the rules exactly, and nothing is stored: both are worked out from `nd_week_scores` each time, so a corrected score corrects them. No database change (`nd_pools.grand_prize_week` and `playoff_week` already hold 17 and 18). Not included: flash winners (rule 17), any money wording.

## Approaches

1. **One pure function works out the finish from the stored scores (picked).** Both pages use it; nothing to keep in step.
2. Store the champion and the field when Week 17 ends. Needs new columns and a repair path when a score is corrected.
3. Work it out in the browser. The commissioner's page and the player page could then disagree.

## Found while building

- A week was only finished by a visit made while it was still current. In 2026 Weeks 2 and 3 were finished over 37 hours after their last game. For Week 17 that would have held back the champion and the playoff, so a visit now also finishes any earlier unfinished week (`getFreshWeeks`).
- At tablet width, 17 week boxes beside the name left no room for the name. They now sit below it under 1024px.
