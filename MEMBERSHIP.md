# Course membership rollout

All new signups use Member, including POST /api/auth/register and admin POST /api/members.
The public response still uses the user key for existing clients. Admins stay in users.
Email and phone login both issue member tokens after migration.

## Existing databases

1. Use a staging copy first. Set MONGO_URI for the intended database. Run
   `node scripts/unifyMembers.js` for a read-only check. Verify the counts against the
   original database. Review any incomplete profiles or duplicate identifiers by ID.
   A conflict blocks the entire move. Never guess which credentials or purchase history
   to keep. Recheck until issues is empty.
2. Before applying, take a restorable backup and pause writes, including registrations,
   profile edits and payment processing. Queue payment notifications for replay.
   Use a replica set or sharded cluster. The migration uses one transaction. A large
   database can exceed its time limit, so measure on the staging copy first.
3. Run `node scripts/unifyMembers.js --apply` during the maintenance window.
   This moves non-admin user records into members with their existing Mongo IDs,
   hashed passwords, referral links, course purchases and commission references.
   It removes moved source rows in the same transaction. Existing member IDs stay
   unchanged. Missing member IDs are assigned. No historical commission is created.
4. Re-run the check and expect zero legacy users, missing IDs and issues. Verify
   admin count, member count, unique member indexes, purchase totals and commission
   totals against the backup. Deploy the updated API before the admin UI and app.
   Test login, course access and referral counts before reopening writes. Migrated
   users must sign in again. Roll back with the database snapshot and matching prior
   API if checks fail before writes resume.

## Eligibility

A positive paid or partially refunded course unlocks personal reports. A complete
refund of the last qualifying course locks them again. Registered referrals remain
linked even when their sponsor has no qualifying purchase. Commission uses the
original six positions. Each distinct direct buyer with a qualifying purchase
unlocks one income level for an active sponsor who also owns a paid course, up to
six. The first direct purchase counts immediately. Duplicate purchases do not
add levels. A full refund of a direct buyer’s last paid course can reduce future
eligibility. Previously credited purchases retain their original commission entries
and only refunds of those purchases reverse them. No commissions are backfilled
when another level opens. Admin
sponsors retain their existing treatment. Withdrawals require active membership, paid course access, approved bank KYC
and available funds. Admins can change the six rates under Level Income. New
confirmations use the latest revision. Reversals use the actual original credit.

## Wallet rollout and manual settlement

Use a transaction-capable MongoDB replica set or sharded cluster and the existing
BANK_ENCRYPTION_KEY. Verify the unique sparse reference index on withdrawals
before accepting payments. Reconcile any transfers made outside this system
before enabling access. Existing net commissions count as opening earnings and
the system has no knowledge of unrecorded prior transfers. Deploy the API before
the dashboard and mobile app.

Requests reserve funds immediately. The dashboard tracks the 24-hour target
from submission. Approval commits the amount for manual transfer to the verified
account captured at submission. The approving administrator must check bank
records before sending money, then enter the bank reference and mark paid.
For uncertain bank outcomes keep the request approved until reconciled. Reject
only if no money was sent. The system never initiates a bank transfer or
automatically releases overdue requests. Refunds after approval can create a
shortfall that future earnings must cover before new funds are available.

## Local verification

Run `MONGOD_BIN=/path/to/mongod node --test test/*.test.js` with a local
MongoDB executable. The test creates its own loopback replica set and uses synthetic
payment confirmations. It does not use MONGO_URI or call Razorpay.
