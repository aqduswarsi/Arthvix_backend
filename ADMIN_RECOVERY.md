# Recover one deleted administrator

This procedure recreates one administrator in `admins`. It leaves `members`,
course purchases, KYC and commission history untouched. It does not re-create
deleted customer accounts. Do not run seedAdmin, unifyMembers or the graph
backfill for this recovery.

## 1. Check the original ID

Use a backend checkout containing scripts/recoverAdmin.js. Run in a private
terminal at the backend root with the same MONGO_URI as the live API. The URI
must include the target database name. If you use a local .env, keep it out of Git.
Use a database backup before applying any production change.

In zsh or bash, set the verified account identifiers. These values are for the
arthbix database and the original admin shown in the panel.

```sh
export ADMIN_RECOVERY_DB=arthbix
export ADMIN_RECOVERY_EMAIL=admin@arthbix.com
export ADMIN_RECOVERY_NAME=Aqdus
export ADMIN_RECOVERY_CODE=ADM767757
node scripts/recoverAdmin.js
```

This command only reads. Verify the database name, directLinks, email and code.
Compare the reported _id with referredBy on existing members whose added_by is
ADM767757, or with a prior admin record from a trusted backup. The script cannot
prove email ownership from the referral code.

If there are no consistent original IDs, stop. Check an isolated backup for the
old administrator alone. Do not invent a sponsor ID or overwrite the live database.
A collision, unexpected account or incorrect database must be resolved before retrying.

## 2. Insert only the verified administrator

Use the same terminal. Enter the 24-character ID alone, without ObjectId or quotes.
Choose a new unique password of at least 12 characters and at most 72 bytes.
The password prompt hides typing. Do not use the password previously shared in chat.

```sh
printf 'Verified admin ID: '
read -r ADMIN_RECOVERY_ID
printf 'New admin password: '
read -rs ADMIN_RECOVERY_PASSWORD
printf '\n'
ADMIN_RECOVERY_ID="$ADMIN_RECOVERY_ID" ADMIN_RECOVERY_PASSWORD="$ADMIN_RECOVERY_PASSWORD" node scripts/recoverAdmin.js --apply
unset ADMIN_RECOVERY_PASSWORD ADMIN_RECOVERY_ID ADMIN_RECOVERY_DB ADMIN_RECOVERY_CODE ADMIN_RECOVERY_NAME ADMIN_RECOVERY_EMAIL
```

Expect Admin inserted. A second run refuses an existing admin. No recovery secret
should be stored in the hosting dashboard. No previous password can be recovered
from a deleted document.

## 3. Switch the running application

Deploy the updated backend with ADMIN_STORAGE=admins in the service environment.
Keep the existing MONGO_URI and JWT_SECRET. This setting is read at startup.
Deploy the admin frontend. Sign in at /admin-portal/login and inspect
/admin-portal/account, Referral Link, Member List and Genealogy. Verify that
the admin keeps ADM767757 and the expected surviving direct members.

In this mode the internal Mongoose key user is retained only to resolve existing
references to the original ID. Its physical collection is admins. The old
/api/users management router is disabled. Ordinary registration uses members.
Old tokens cannot sign in as the recovered administrator. The switch is opt-in.
Removing ADMIN_STORAGE restores legacy lookup only and cannot restore deleted data.

## Isolated tests

Run MONGOD_BIN=/path/to/mongod node --test test/*.test.js in a test shell with
ADMIN_STORAGE unset. The tests use disposable local replica sets.
