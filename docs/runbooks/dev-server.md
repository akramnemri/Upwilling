# Runbook — Recette on the client's development server (ADR-027) [HUMAN]

- Who: the supervisor (the **operator**: your personal login on the server), with the machine's owner for the
  steps that need their rights. The agent never connects to the server.
- What: recette moves from the laptop to the client's development server, keeping its data and its three public
  addresses. The laptop stays as the standby. Production does **not** go on this server (ADR-027).
- Files: `infra/server/scripts/provision.sh` and `verify.sh` (`--shared-host`), plus the same compose projects as
  on the laptop: `compose.deploy-agent.yaml`, `compose.backup.yaml`, `compose.funnel.yaml`.
- Placeholders: `<operator>` is your login on the server, `<server>` its address in Tailscale (from the client),
  `<tailnet>` your tailnet's DNS name (`tailXXXX.ts.net`, as in `local-server.md` §9).
- Synthetic data only on this machine, and no production secret ever: its administrators can read everything.

Order: §1 → §8 can be done while the laptop keeps serving recette. Only §9 (cutover) changes what visitors see,
and it can be undone in a few minutes.

## 1. Before you start (with the machine's owner)

| Check | Why |
|---|---|
| The machine is **online** in Tailscale and its **key expiry is disabled** (owner: Machines → the server → … → Disable key expiry) | On 2026-12-10 the console showed it offline with an expired key: nobody can reach it until the owner fixes that |
| You accepted the owner's Tailscale invitation, and `ssh <operator>@<server>` works | Every step below runs in that SSH session |
| Whether you have `sudo` (`sudo -v`) | Without it, the owner runs the three `sudo` commands of this runbook (§3, §7) |
| The server can reach `github.com`, `ghcr.io`, `download.docker.com` and Tailscale (`login.tailscale.com`) | The image, the compose files, Docker and Funnel are all downloaded or connected outbound |

## 2. First look (read-only)

```bash
uname -m; nproc; free -h; df -h / /var
docker --version; docker compose version
ls -la /srv
```

Send the output to the agent (it contains no secret). Expected: `x86_64`, at least 20 GB free under `/var`
(images, database, backups). Docker may be missing: §3 installs it. If Docker exists **without** `docker compose`,
the owner installs the `docker-compose-plugin` package first.

## 3. Prepare the machine (once)

Get the repository's files (public repository, no credentials):

```bash
git clone --depth 1 --branch develop https://github.com/akramnemri/Upwilling.git ~/upwilling-src
```

(If `git` is missing: `sudo apt-get install -y git`, or ask the owner.)

Then, **with sudo** (yours, or send these two lines to the owner with your login in place of `<operator>`):

```bash
sudo bash ~/upwilling-src/infra/server/scripts/provision.sh --shared-host --operator <operator> --dry-run
sudo bash ~/upwilling-src/infra/server/scripts/provision.sh --shared-host --operator <operator>
```

The dry run lists what would change. The real run installs Docker if it is missing (an existing Docker is left
exactly as it is), adds `<operator>` to the `docker` group and creates `/srv/upwilling`. It never touches the
machine's users, SSH, firewall or updates: those stay the owner's. Running it again changes nothing.

**Log out and log in again** (the new group applies to new sessions), then, without sudo:

```bash
bash ~/upwilling-src/infra/server/scripts/verify.sh --shared-host --operator <operator>
```

Expected: `Result: 0 failed`. Send the output to the agent (no secret in it). A warning about free disk space
needs an answer from the owner before §5.

## 4. The server folder

`/srv/upwilling` mirrors `C:\upwilling-server` on the laptop. Copy the repository files into it:

```bash
cd ~/upwilling-src && git pull --ff-only
S=/srv/upwilling
cp infra/server/compose.deploy-agent.yaml "$S/agent/"
cp infra/server/deploy-agent/agent.sh "$S/agent/deploy-agent/"
cp infra/server/compose.backup.yaml "$S/backup/"
cp infra/server/backup/* "$S/backup/backup/"
cp infra/server/compose.funnel.yaml "$S/funnel/"
cp infra/server/caddy/Caddyfile.funnel "$S/funnel/caddy/"
cp infra/server/tailscale/serve-*.json "$S/funnel/tailscale/"
chmod 644 "$S"/funnel/caddy/* "$S"/funnel/tailscale/*
```

The two `funnel/` subfolders are readable by everyone on purpose: the Caddy and Tailscale containers run as other
users, and those files hold no secret. Everything else stays yours only (mode 750).

## 5. The `.env` files (you, never in a chat)

Create each file with `umask 077` first, so it is readable by you only (mode 600; `verify.sh` checks it):

```bash
umask 077
nano /srv/upwilling/recette/.env
```

**`recette/.env`**: the same lines as the laptop's `C:\upwilling-server\recette\.env` (`local-server.md` §3):

- `POSTGRES_PASSWORD` and `APP_DB_PASSWORD`: **new** values (`openssl rand -hex 32`, two different ones). This is a
  new database server.
- `PAYLOAD_SECRET`: the **same** value as the laptop's, so the restored data (§8) behaves as it did there. A new
  value also works, but signs everyone out and voids pending reset links.
- `LOG_LEVEL`, `SITE_URL_UPWILLING`, `SITE_URL_CAREERBOOST`, `ADMIN_URL`, `AUTH_COOKIE_DOMAIN` and, if you set them,
  the `TURNSTILE_*` keys: the same as the laptop's. The public names do not change (ADR-027).

Keep the new values in your password manager. Do not set `APP_IMAGE`.

**`backup/.env`**: start from the template, then set the public key:

```bash
cp ~/upwilling-src/infra/server/.env.backup.example /srv/upwilling/backup/.env
nano /srv/upwilling/backup/.env
```

`BACKUP_AGE_RECIPIENT=` gets the **same** `age1…` value as the laptop's `C:\upwilling-server\backup\.env` (a public
key, not a secret). The private key stays in your password manager and on your PC.

`agent/.env` and `funnel/.env` come later (§7, §9).

## 6. Start the deploy agent

```bash
cd /srv/upwilling/agent
docker compose -f compose.deploy-agent.yaml up -d
docker compose -f compose.deploy-agent.yaml logs -f agent
```

Expected within a few minutes (Ctrl+C stops following, not the agent): `started: stacks 'recette'`, `deploying
<commit>`, `no backup container configured` (normal until §7), `migrations`, `deployed <commit>`. The commit is the
one recette runs on the laptop. Check:

```bash
docker ps --format "table {{.Names}}\t{{.Status}}" --filter name=upwilling
docker exec upwilling-recette-web-upwilling-1 node -e "require('http').get({host:'127.0.0.1',port:3000,path:'/api/version',headers:{host:'recette.upwilling.fr'}},r=>r.pipe(process.stdout))"
```

From now on, both the laptop and the server deploy every merge to `develop`. Nobody outside reaches the server's
recette yet: it is not public before §9, so leave its admin empty until §8.

## 7. Backups

```bash
cd /srv/upwilling/backup
docker compose -f compose.backup.yaml build
docker compose -f compose.backup.yaml up -d --wait
docker compose -f compose.backup.yaml logs --tail 20 backup
docker compose -f compose.backup.yaml run --rm restore list
```

Expected: `backed up app as recette-app-….dump.age`, and `list` shows it. (`/srv/upwilling/backups` belongs to the
backup container's user, so `list` is how you look into it.)

Then tell the agent about the backup container, for the backup taken before each migration:

```bash
echo 'BACKUP_CONTAINER_RECETTE=upwilling-backup-backup-1' > /srv/upwilling/agent/.env
cd /srv/upwilling/agent && docker compose -f compose.deploy-agent.yaml up -d
```

## 8. Move recette's data (a restore)

The laptop's recette database comes over as a backup, restored with `restore.sh` (`backup-restore.md` §4). Uploaded
images do not come over (never backed up, ADR-026): re-upload the few that matter after the move.

**a. On the laptop** (Docker Desktop running), when both machines run the same commit (compare `/api/version`,
§6 and `local-server.md` §5). In PowerShell:

```powershell
cd C:\upwilling-server\backup
docker compose -f compose.backup.yaml run --rm backup once
docker compose -f compose.backup.yaml run --rm restore list
```

The last name in the list is the fresh backup. Copy it, and the private key, to your home folder on the server:

```powershell
scp C:\upwilling-server\backups\<backup name> <operator>@<server>:
scp $env:USERPROFILE\upwilling-backup-key\age-key.txt <operator>@<server>:
```

**b. On the server.** The backup container's user (uid 999) must own both files, which needs `sudo` (yours or the
owner's):

```bash
sudo install -o 999 -g 999 -m 600 ~/<backup name> /srv/upwilling/backups/
sudo chown 999:999 ~/age-key.txt && sudo chmod 600 ~/age-key.txt
cd /srv/upwilling/backup
docker compose -f compose.backup.yaml run --rm -v "$HOME/age-key.txt:/run/secrets/age-identity:ro" restore check <backup name>
docker compose -f compose.backup.yaml run --rm -v "$HOME/age-key.txt:/run/secrets/age-identity:ro" restore apply <backup name>
rm -f ~/age-key.txt ~/<backup name>
```

Expected last line of `apply`: `restored <backup name> into app on recette`. The `rm` takes the private key off the
shared machine right away: the password manager and your PC keep it.

**If `check` or `apply` fails:** recette stays as it was (empty). Send the output to the agent. To go on without the
data, skip to §9 and create the first administrator right after the cutover (`local-server.md` §3, "First
administrator"), before sharing the links.

## 9. Cutover: the public names move to the server

Ten minutes, best when nobody is testing. The addresses stay `https://{upwilling,careerboost,admin}-recette.<tailnet>.ts.net`.

1. **Laptop**, stop its public access (its stacks keep running):
   ```powershell
   cd C:\upwilling-server\funnel
   docker compose -f compose.funnel.yaml stop
   ```
2. **Tailscale console → Machines**, for each of the three laptop devices `upwilling-recette`,
   `careerboost-recette`, `admin-recette`: **…** → **Edit machine name** → uncheck **Auto-generate from OS
   hostname** → add `-laptop` (e.g. `upwilling-recette-laptop`) → Save. This frees the names.
3. **Tailscale console → Settings → Keys → Generate auth key**: as in `local-server.md` §9a.3 (reusable, 1 day,
   not ephemeral, tag `tag:upwilling-recette`). The tailnet policy from §9a already fits: nothing to change.
4. **Server**, create the Funnel `.env` from the template and fill it in: `RECETTE_BASIC_AUTH_USER` and
   `RECETTE_BASIC_AUTH_HASH` copied from the laptop's `C:\upwilling-server\funnel\.env` (same recette password),
   and `TS_AUTHKEY=` followed by the new key. Then start it:
   ```bash
   umask 077
   cp ~/upwilling-src/infra/server/.env.funnel.example /srv/upwilling/funnel/.env
   nano /srv/upwilling/funnel/.env
   cd /srv/upwilling/funnel && docker compose -f compose.funnel.yaml up -d --wait
   ```
5. **Console → Machines**: three new devices named exactly `upwilling-recette`, `careerboost-recette`,
   `admin-recette`, tag `tag:upwilling-recette`. If one is named `…-1`, a laptop device still holds the name: see
   "Undo" below, fix the rename, and try again.
6. Remove the key from `funnel/.env` (keep the line `TS_AUTHKEY=`) and **revoke** it in Settings → Keys.
7. Checks, from your browser:

| Check | Expected |
|---|---|
| Each address | The recette password prompt, then the site |
| `https://upwilling-recette.<tailnet>.ts.net/api/version` | The latest `develop` commit, without a password |
| Admin login with an account from the laptop's recette | Works (the data moved, §8) |
| A password reset from the admin, then `ssh -L 8026:127.0.0.1:8026 <operator>@<server>` and <http://127.0.0.1:8026> | The email is in the server's Mailpit |

**Undo** (back to the laptop): on the server `docker compose -f compose.funnel.yaml stop`; in the console rename the
server's three devices with `-server`, and the laptop's back without `-laptop`; on the laptop
`docker compose -f compose.funnel.yaml start`.

## 10. "All working" checklist, then stop the laptop's agent

Stop the laptop's deploy agent only when **every** line holds (supervisor, 2026-12-10), after at least three days
of normal use:

- [ ] `verify.sh --shared-host` shows `0 failed`.
- [ ] A merge to `develop` was deployed on the server (agent log: `deployed <commit>`, with `pre-migration backup`),
      and the workflow's public check passed (not a warning).
- [ ] The three addresses, the admin login and an email to Mailpit work (§9 table).
- [ ] `restore list` shows a backup for each day since §7.
- [ ] The restore proof (`backup-restore.md` §5) passed on the server (paths as in §8b, the key removed afterwards).
- [ ] After a reboot of the server (planned with the owner), every UpWilling container came back by itself:
      `docker ps --filter name=upwilling`.

Then, on the laptop:

```powershell
cd C:\upwilling-server\agent
docker compose -f compose.deploy-agent.yaml stop
```

The laptop keeps its stacks, its backups and its stopped Funnel as the standby (ADR-027). Tell the agent: STATUS
records the date.

## 11. Everyday operations on the server

The commands of `local-server.md` §8 and `backup-restore.md` §3 work as they are, with `/srv/upwilling/...` in
place of `C:\upwilling-server\...`. Differences:

| Task | On the server |
|---|---|
| Update a copied file after it changed in the repository | `cd ~/upwilling-src && git pull --ff-only`, repeat its `cp` line from §4, then `up -d --force-recreate` in its folder |
| Read recette's emails | `ssh -L 8026:127.0.0.1:8026 <operator>@<server>`, then <http://127.0.0.1:8026> |
| Check the machine | `bash ~/upwilling-src/infra/server/scripts/verify.sh --shared-host --operator <operator>` |

- **Never** `down -v` on `upwilling-recette`: it deletes the database. Never stop or remove containers that are not
  UpWilling's: other people use this machine.
- The owner's reboots and updates are theirs. Containers restart by themselves (`unless-stopped`); if recette is down
  after a reboot, check `docker ps -a --filter name=upwilling` first.
- Problems: send the agent the command and its output, never a `.env` or the key.
