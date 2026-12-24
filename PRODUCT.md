# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Players** — friends, family, and office groups joining a pool someone they know runs. They arrive from a group text or an email link, almost always on a phone, often mid-conversation or on game day. Many have no account: NFL Desperation players hold a private token link; Squares and March Madness players view a public page. Their jobs: find their square / pick / team, make picks before the lock, check standings, see who won.
- **Commissioners** — the person running a pool (Brandon; Derek Curlee for NFL Desperation). Logged in, usually on a laptop for setup and a phone on game day. Their jobs: set up the pool, get players in, enter or sync scores, answer "did I win?" texts.
- **Super admin** — Brandon, who operates the platform and every pool type.

## Product Purpose

Run the office-pool formats friend groups already play — the paper squares sheet, the weekly pick sheet, the bracket draw — without the spreadsheet, the group-text scorekeeping, or a gambling app. Success: players get in from one link with no friction, always know where they stand, and the commissioner stops fielding "did I win?" questions.

## Positioning

A private, ad-free, money-free home for a specific group's own pools, run by someone they know. Formats are faithful to how the group already plays (house rules like reverse scoring, every-score squares, "all picks must hit"), not a generic contest engine. Money is handled outside the app by the commissioner.

Long-term audience is **undecided**: it may stay with Brandon's circles or open to any commissioner. Design for the current circles without closing the door on strangers signing up.

## Operating Context

- Links travel through group texts and email; the link preview and first screen are the front door.
- Active pool types: **Squares** (Super Bowl / NFL playoffs / March Madness; 10×10 or 5×5 grid, public view page, realtime winners), **NFL Desperation** (weekly picks, ~57 live players in 2026, every pick hidden until the Sunday 12:00 PM CT lock), **March Madness blind draw** (next run March 2027). Golf is paused; Bowl Buster code is removed.
- Game-day rhythm matters: Sunday lock, live scores, final results.
- Commissioners also run the season by email (Derek writes funny weekly recap emails).

## Capabilities and Constraints

- Next.js 16 App Router, Tailwind v4, shadcn/ui primitives, Supabase (auth, RLS, realtime). Vercel deploys on push to main.
- Light theme only (dark mode is disabled).
- NFL Desperation players have no account; the token URL is the credential. Visibility rule: nothing about another player's week shows before the Sunday lock.
- Desperation score display is `X/Y · P` (correct / counting picks · max still possible); season totals count finalized weeks only.
- Terminology in use: pool, commissioner, entry, pick, lock, organization (org). "Organization" may be renamed for friend groups — undecided.
- Visual changes may ship anytime, including to live Desperation pages, as long as the pick flow behaves exactly the same.

## Brand Commitments

- Name is **"Drewsbracket"** (one word), on drewsbracket.com. It replaced the placeholder "BN Pools" in December 2026. It is spelled once (`SITE_NAME` in `frontend/src/lib/site.ts`), so never type it into a component, title or email. The logo draws the letters as shapes, so a rename also means redrawing it.
- Existing copy voice is casual and a little wry ("How desperate are you willing to get?", "Bookmark it this time — we won't judge", "Ties share a rank. There are no tiebreakers."). Keep that voice.
- Brandon explicitly wants the app to feel custom and human, "professional but clean and always easy to use", and not template/AI-generated.

## Evidence on Hand

- Real pool data exists (squares: "SB Every Score", "NFL Playoffs"; MM "2026 Blind Draw"; Desperation 2026). No testimonials, press, or usage metrics — don't fabricate any.
- The logo was approved by Brandon and Drew on 2026-12-15: original artwork in `docs/brand/drewsbracket-logo-original.png`, the clean redraw the site uses in `frontend/src/components/brand/logo-art.ts`. No other brand assets exist.

## Product Principles

1. **One link, no friction.** A player should get from a text message to their square, pick, or standing in one tap, with no account where the format allows it.
2. **Always answer "where do I stand?"** Every player-facing page leads with the viewer's own position, then everyone else.
3. **Faithful to the house rules.** Model how the group actually plays; explain the rule in plain words at the moment it matters.
4. **The moments are the product.** Picks locking, scores landing, and a winner being decided deserve the most care.
5. **Fair and private by default.** Hidden-until-lock and private links are promises; never leak them for convenience.

## Accessibility & Inclusion

Players skew casual and mobile, across a wide age range (friends and family). Treat WCAG 2.1 AA as the floor: 4.5:1 text contrast, 44px touch targets, pinch-zoom allowed, meaning never carried by color alone.
