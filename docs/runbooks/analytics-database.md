# Runbook — Analytics database

- Who: the developer locally; a human on the servers. An agent never runs anything on recette or production.
- When: to switch the analyst's database on, change a password, check it, or remove it.
- What it is: [module document](../modules/analytics-database.md), [ADR-044](../decisions/ADR-044-analytics-database.md).

Off by default. Nothing below is needed for the sites to run.

## Locally

```bash
docker compose -f infra/local/compose.yaml up -d postgres
bash infra/local/create-analytics-database.sh
```

Put the `ANALYTICS_DATABASE_URL` line of `.env.example` in `apps/web/.env.local`, then start the worker (`pnpm --filter @upwilling/web worker`).
It copies at once, then once a day. Read it as the analyst would:

```bash
docker compose -f infra/local/compose.yaml exec -e PGPASSWORD=analytics-reader-local-only postgres \
  psql -h 127.0.0.1 -U analytics_reader -d analytics -c "select * from copy_info"
```

## Recette, then production

The deploy agent uses the compose files of the release: this one must be deployed first.

1. Generate two passwords, `openssl rand -hex 32` each, different on each stack. Keep them in the password manager.
2. In `/srv/upwilling/<stack>/.env`, fill in `ANALYTICS_WRITER_PASSWORD` and, if somebody will read it, `ANALYTICS_READER_PASSWORD`.
3. Create the database and restart the worker: the next deploy does it. To do it now, in the folder and with the options used to
   start the stack (`compose-stacks.md` §5 and §7):

   ```bash
   docker compose -f compose.<stack>.yaml run --rm db-setup      # ends with « analytics database: ready »
   docker compose -f compose.<stack>.yaml up -d worker
   ```

4. Check after a minute: `docker compose -f compose.<stack>.yaml logs --tail 50 worker` has `"step":"analytics-copy"` with « step done », and

   ```bash
   docker compose -f compose.<stack>.yaml exec postgres psql -U postgres -d analytics -c "select * from stats.copy_info"
   ```

Update the backup scripts on the server too (`restore-steps.sh`, `backup-restore.md`): a restored database must stay closed to the reader.

## Problems

| What you see | What to do |
|---|---|
| `analytics-copy`, « step failed » in the worker's log | The sites and the other steps are not affected; the last copy stays readable. It tries again every hour. Read `err` |
| `copied_at` is more than two days old | The worker is stopped, or the copy fails: see its log |
| `password authentication failed` | The password was changed in `.env` only: run `db-setup`, then restart the worker |
| `schema "stats" does not exist` | `db-setup` did not run with the password set, or the address is wrong |

- **Change a password:** new value in `.env`, `db-setup`, restart the worker, give the reader's to the analyst.
- **Close the reader's access:** empty `ANALYTICS_READER_PASSWORD`, run `db-setup`. Connections already open stay until they end.
- **After a restore:** nothing to do. Totals follow at the next copy. `db-setup` closes the restored database to the reader again.

## Backup

None, on purpose: `BACKUP_DATABASES` stays `app`. If the database is lost, run `db-setup` and restart the worker: it is whole again.

## Remove it

Empty both variables, restart the worker, then, **after checking that the name is `analytics` and not `app`**:

```bash
docker compose -f compose.<stack>.yaml exec postgres psql -U postgres -d app \
  -c "DROP DATABASE analytics" -c "DROP ROLE analytics_writer" -c "DROP ROLE analytics_reader"
```
