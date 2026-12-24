# The create-pool window, in two short steps

Short design (a small change). Approved approach: two steps.

## Why

The window is long and asks things a commissioner who is not technical has to stop and think about:
a "Season Label (optional)" nobody uses, a "Public URL Slug" in code type, and, for Squares, every
option at once. Golf and the blind draw do not appear at all (they are switched off on Site
Settings), so nobody can tell the site has them.

Success: someone running their first pool gets through it without wondering what a field means.

## Goals

- First screen asks only **what kind of pool**. Second screen asks only what that kind needs.
- No season label. No "slug": the address is shown as the finished link.
- Golf and the blind draw show, greyed out, as **Coming soon**.

## Non-goals

- Nothing about what a new pool is made of changes: the same rows, the same games, the same
  statuses as today.
- Golf and the blind draw are not changed or turned on.
- Old pools keep their season label, and it keeps showing where it shows today.

## Approaches

1. **Two short steps** (picked). Type first, then a screen with only that type's questions.
2. One window, trimmed: today's window without the season label and with better link wording.
   Smallest change, but a single-game Squares pool is still a long form.
3. Name only, the rest later on the Settings tab. Ruled out: which games a Squares pool has, and
   the Bowl Buster and Desperation link, cannot be changed after the pool is made.

## The design

**Step 1, "What kind of pool?"** One card per type, a name and one plain line each, two across
(one across on a phone):

- Squares · A 10×10 grid; the score picks the winning square
- Bowl Buster · Pick the winner of every bowl and the playoff
- NFL Desperation · One pick a week, all or nothing
- Golf · Pick golfers by tier · **Coming soon**
- March Madness blind draw · Each player is dealt a team · **Coming soon**

The blind draw is no longer called just "March Madness", which is also one of the Squares choices.

A type switched off on Site Settings is the one that shows as Coming soon: greyed, not pressable,
still listed. (My call. It means a type turned off for the off-season, say Bowl Buster in spring,
also reads Coming soon, which is true enough. Site Settings itself does not change.) Pressing an
available card goes to step 2. Step 1 always shows, even if only one type is on.

**Step 2, titled with the type**, a `Back` link to step 1, then:

- **Pool name.** The example in the box uses the current year (today's examples say 2025).
- **Link for players.** Shown as the whole address, e.g. `drewsbracket.com/bowls/bowl-buster-2026`,
  filled in from the name as it is typed. `Change` opens a box to edit the last part. One line
  under it says what the link is for (Squares: anyone with it can see the grid; Bowl Buster:
  players fill out their picks there; Desperation: players join there and get their own private
  link). If it is taken: "Someone already uses this link. Try another." The availability check
  stays as it is today.
- **Squares only, "Which games?"**: NFL playoffs (13 games), March Madness (63 games), One game
  (Super Bowl and the like), College football (the playoff, or every bowl too). For One game: the
  game's name, the two teams (optional, can be set later), and how winners are picked: after each
  quarter, every score, or both. That last one is a single dropdown with `After each quarter` already
  chosen (2026-12-23: three cards made the one-game step too busy). It is asked here because it cannot
  be changed later.
- Bowl Buster and Desperation keep their one line saying the schedule loads from ESPN afterward.
- **Reverse scoring** leaves this window. New Squares pools start with it on, as today; it is
  already a switch on the pool's Settings tab.

Buttons: `Create pool` on step 2 (disabled while the link is being checked or is taken), `Cancel`
on both. Closing the window and opening it again starts at step 1.

## Constraints

- Works at 375px wide; 44px tall touch targets; the site's tokens and `DESIGN.md`; no money words.
- Only org admins and the super admin can open it, as today.

## Left to the builder

The exact wording of each card's line and the helper lines, within the meaning above; the card
layout; how the `Change` box opens.
