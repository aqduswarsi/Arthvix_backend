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
sponsors retain their existing treatment. Payout review uses active course access,
approved KYC and positive net commissions. It records no withdrawals or transfers.

## Local verification

Run `MONGOD_BIN=/path/to/mongod node --test test/membership.test.js` with a local
MongoDB executable. The test creates its own loopback replica set and uses synthetic
payment confirmations. It does not use MONGO_URI or call Razorpay.
