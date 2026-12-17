# Deleting an account

Approved by Brandon on 2026-12-17 ("Build it").

## Why

Players who need no account have made one by mistake. The new front page stops most of that, but the accounts already made stay on the Users screen for good: they could only be deactivated.

## Goals

- The super admin can delete an account that runs nothing and has nothing attached to it.
- Nothing about a pool changes: no entry, pick, square, score or private link goes with the account.
- The change history says who deleted whose account.

## Not goals

- Deleting someone who runs or has run a pool, with a hand-over to somebody else. Deactivate them.
- Deleting several accounts at once, or a person deleting their own account.
- Deleting a Bowl Buster or Desperation player: that is done in the pool.

## Approaches

1. **Only accounts with nothing attached** (picked). The database decides, in the same step as the deletion.
2. Delete anyone and hand over or blank out what they made. More to get wrong, for nobody who needs it today.
3. The sign-in service's own delete. It cannot check first, it takes blind draw entries along (`mm_entries.user_id` cascades), and the history cannot say who pressed the button.

## What it does

- `account_holds(user)` in the database lists what keeps an account: being a super admin, running a pool (commissioner) or an organization (admin), having set up or run one before (created it, made its invite link, approved someone), an entry or a square under the account. It is the one rule: the Users screen shows its answer in words, and `delete_account(user)` refuses on it.
- `delete_account(user)` locks the account, asks `account_holds`, then deletes the profile and the sign-in together. A membership that only lists them as a member goes with the account. Only the site's server can call either one.
- `POST /api/admin/users` gets the action `delete` (super admin only).
- On the Users screen each person has `Delete` beside `Deactivate`, or the reason in plain words in its place. The window names the person and their email, says what goes and what stays, and that it cannot be undone.
- Afterwards they cannot sign in, every page is closed to them, and the same email can make a new account.
- `record_change()` also records a deleted profile: `deleted Pat's account`, with no email address.

## Database change

`docs/migrations/2026-12-17-delete-account.sql`, rollback in the file. It changes no row.
