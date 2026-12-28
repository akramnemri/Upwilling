# ADR-034 — Restoring production: a separate command that sets the old database aside

- Status: Accepted provisionally (the supervisor tries it before the launch, `restore-production.md` §0)
- Date: 2026-12-29
- Source: launch review, point R4 (Task 5.9). Completes ADR-026, whose restore stays limited to recette
- Checked against PostgreSQL 18 (`ALTER DATABASE … RENAME` works inside a transaction and fails while anybody is
  connected) and Docker's DNS, by `infra/server/test/smoke-backup.sh`

## Context

`restore.sh` refuses any server but recette, so that a mistake never reaches production. The live site also needs a way back
after a loss, used rarely, under stress, by one person.

## Decision

1. **Its own script and compose file** (`restore-production.sh`, `compose.restore-production.yaml`). Recette's command gains no
   option: it still cannot reach production, and this one refuses every server but production (`cluster_name`).
2. **Guards, in order:** a production backup only; decrypted to its last byte; role `app` present; no application running
   (Docker's DNS knows a service's name only while it runs, and an idle one holds no connection) and no open connection;
   the human types `production`.
3. **Two ways back.** An encrypted copy of the current state goes to the backups and is read back. The current database is then
   **renamed, not deleted**, in the same transaction that puts the restored one in place. `undo` exchanges them again.
4. **`apply-without-copy`** exists because a damaged database may be impossible to copy, which is when a restore is needed.
   The old database is still set aside.
5. **`agent.sh start-again <stack>`** starts the deployed release again after the restore, with its migrations and its checks.
   Without it the agent would do nothing (the tag has not moved), and a backup from before a migration would not match the code.

## Alternatives

- **An option of `restore.sh`:** one wrong word away from production every day.
- **Deleting the old database, as on recette:** going back would then take a full restore, and nothing would remain when no copy
  could be made.
- **Point-in-time recovery (WAL archiving):** loses minutes instead of up to a day. More to run and watch; see below.

## Consequences

- Up to 24 hours of data can be lost. The PO should know this figure (ADR-026 keeps the interval adjustable).
- The database takes twice its size on the disk until `forget`, and the copy set aside holds personal data: delete it after a week.
- The agent and the applications are stopped by hand: the script has no Docker socket.

## Revisit when

A day of lost data is no longer acceptable (courses sold online): shorter interval, or WAL archiving.
