# Runbook — Restore production's database [HUMAN]

- For: data of the live sites was lost or damaged. **Not** for a broken version of the code: that is a rollback
  (`launch-careerboost.md` §6), and it loses nothing.
- Who: the supervisor, on the server. The PO agrees first: **everything entered since the backup disappears.**
- Time: about 30 minutes, of which a few for the machine. The sites are closed meanwhile. Take that time.
- Decision: ADR-034. Files: `infra/server/compose.restore-production.yaml`, `infra/server/backup/`.

**You cannot break more than is already broken.** The current database is copied, then renamed, never deleted. If a
command says `refused` or `stopped`, nothing was changed: read the line, fix the cause, run it again.

`$S` below is the server folder: the one holding `agent/`, `backup/` and `production/` (`/srv/upwilling`).
Commands run as `deploy`, those with `sudo` as your admin login (`deploy` has no `sudo`): keep two terminals open.

## 0. Once, on a quiet day (part of the launch conditions)

```bash
S=/srv/upwilling
cp ~/upwilling-src/infra/server/compose.restore-production.yaml $S/backup/
cp ~/upwilling-src/infra/server/backup/* $S/backup/backup/
cp ~/upwilling-src/infra/server/deploy-agent/agent.sh $S/agent/deploy-agent/
cd $S/backup && docker compose -f compose.backup.yaml build
cd $S/agent && docker compose -f compose.deploy-agent.yaml up -d --force-recreate
```

Then do §1 to §6 once, **before the site opens**, with only test content in production, including « Go back » (§5).
Write down how long it took.

## 1. Before touching anything

| ☐ | Step |
|---|---|
| ☐ | Close the site: Cloudflare Access on `careerboost.upwilling.fr`. Leave `hooks` open: Stripe sends again for three days what the server does not answer |
| ☐ | Write down the time, and what is wrong. Tell the PO |
| ☐ | Approve no deployment on GitHub until the end |
| ☐ | Get the private backup key from the password manager |

Put the key in memory only, readable by the restore container (user 999):

```bash
sudo install -o 999 -g 999 -m 400 /dev/null /dev/shm/age-key.txt
sudo nano /dev/shm/age-key.txt
```

Paste the whole key, save, close. If the key was ever changed, paste the old and the new one, one per line.

Then a shortcut. **Keep this terminal open until the end**; in a new one, type these lines again:

```bash
S=/srv/upwilling
cd $S/backup
restore() { docker compose -f compose.restore-production.yaml run --rm -v /dev/shm/age-key.txt:/run/secrets/age-identity:ro restore-production "$@"; }
```

## 2. Choose the backup

```bash
restore list
```

The time in a name is **UTC**: French time minus 1 hour in winter, minus 2 in summer. Take the last one from **before** the
damage. There is one a day, and one just before each deployment.

```bash
restore check <backup name>
```

Expected: `… is complete and readable: <n> table(s) with data`. If not, take the one before.

## 3. Stop the agent and the applications

```bash
docker compose -p upwilling-deploy-agent stop
docker compose -p upwilling-prod rm --stop --force web-upwilling web-careerboost cms worker
docker compose -p upwilling-prod ps
```

Expected: only `postgres` is left, `healthy`. These containers hold no data. **Never `down`, never `-v`:** that would delete
the database.

## 4. Restore

```bash
restore apply <backup name>
```

It checks everything, shows what will be lost, and asks you to type `production`. Then expect, in this order:

1. `SAFETY COPY: production-app-….dump.age` — an encrypted copy of the current state, with the other backups;
2. `restoring …`;
3. `KEPT: the replaced database is now app_before_…` — **write this name down**;
4. `restored … into app on production`.

Start the applications again, with the same version as before. This also brings an older backup's tables up to date:

```bash
cd $S/agent
docker compose -f compose.deploy-agent.yaml run --rm agent start-again production
```

Expected last line: `started <commit> again`. Then check, still behind Cloudflare Access:

| ☐ | Check |
|---|---|
| ☐ | `https://careerboost.upwilling.fr/api/ready` answers 200 |
| ☐ | The home page and the latest news are those of the backup's day, with their images |
| ☐ | You can sign in to the admin; the newest messages, members and donations are those of the backup's day |
| ☐ | What was lost or damaged is back |

**All good → §6. Something wrong → §5.**

## 5. Go back

Puts the state from before §4 back, in seconds. Do §3 again (the agent is already stopped), then:

```bash
cd $S/backup
restore undo <app_before_… name>
cd $S/agent
docker compose -f compose.deploy-agent.yaml run --rm agent start-again production
```

The restored database is set aside in turn: `undo` can itself be undone. To try another backup, start again at §2.

## 6. Finish

| ☐ | Step |
|---|---|
| ☐ | Delete the key: `sudo rm /dev/shm/age-key.txt` |
| ☐ | Start the agent: `docker compose -p upwilling-deploy-agent start` |
| ☐ | Remove Cloudflare Access from the site (**keep it on `admin`**) |
| ☐ | Payments made since the backup: compare Stripe's list with the admin. In Stripe, « Resend » works for events of the last 15 days. A payment whose order no longer exists cannot be matched: the PO decides, member by member (enter it by hand, or refund) |
| ☐ | Receipts sent since the backup: their numbers may be given a second time. List them from the emails sent in Brevo and tell the accountant |
| ☐ | Accounts deleted since the backup at a person's request are back: delete them again |
| ☐ | Emails waiting on the backup's day may leave a second time: tell the association |
| ☐ | Images added since the backup are still on R2, no longer in the admin: add them again. Images deleted since then show as broken: replace them |
| ☐ | Tell the PO what was lost, from when to when. Personal data lost or exposed: `launch-careerboost.md` §6, last line |

**A week later, once everything is right**, delete the database set aside: it holds personal data.

```bash
cd $S/backup && docker compose -f compose.restore-production.yaml run --rm restore-production list
docker compose -f compose.restore-production.yaml run --rm restore-production forget <app_before_… name>
```

The encrypted safety copy disappears by itself after 35 days, like the other backups.

## 7. When it refuses

| Message | Meaning | What to do |
|---|---|---|
| `still running: …` | An application is up | §3 |
| `in use by: pg_dump` | A backup is being made | Wait a minute, try again |
| `in use by: …`, or `is being accessed by other users` | Somebody is connected to the database | Close that session, try again |
| `stopped: nothing was changed` | You typed something else than `production` | Run it again |
| `no safety copy, so nothing was changed` | The current database or the destination cannot be read or written | Read the lines above. Destination full or unreachable: fix that. The database itself is damaged: `restore apply-without-copy <backup>`: it is then only set aside on this server |
| `the safety copy cannot be read back` | Usually the key does not match `BACKUP_AGE_RECIPIENT` | Put both keys in the file (§1) |
| `no identity matched any of the recipients` | The wrong private key for this backup | The key used on the backup's day |
| `this server reports cluster_name …` | Not production's database | Do not work around it: call the developer |
| `no role 'app' yet` | A new, empty server | §8 |
| `FAILED to start … again` | An application or a migration failed | Read the lines above. If in doubt, §5, then the developer |

## 8. The server itself is lost

Set up the new server and its stacks (`server-setup.md`, `launch-careerboost.md` §2, steps 2 to 5) with new secrets and
the same backup destination, and let the agent deploy: production is then empty and healthy. Do not create an
administrator. Continue here at §1: the restored data brings the accounts back.
