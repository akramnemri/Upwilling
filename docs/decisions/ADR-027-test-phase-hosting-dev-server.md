# ADR-027 — Test-phase hosting on the client's development server

- Status: **Accepted** (supervisor, 2026-12-10: "go, defaults")
- Date: 2026-12-10
- Supersedes: ADR-021 (Oracle Cloud VM, never created: no card for Oracle's verification). Amends: ADR-020 (adds
  a shared-host mode), ADR-025 (Funnel moves to this server; the laptop becomes a standby), ADR-026 (backups on
  this server). Relates to: ADR-003, ADR-017, ADR-022, ADR-024.
- Sources: the client's description of the machine (2026-12-10, kept out of this public repository); Tailscale
  "Machine names" (last validated 2026-01-05: renaming, "Auto-generate from OS hostname", `-1` suffix on a name
  clash, MagicDNS name follows the machine name).

## Context

Since 2026-10-26 recette has run on the supervisor's laptop (ADR-024, ADR-025). The laptop overheats and is often
off, so recette is offline most of the time. The supervisor decided on 2026-12-10 to move before Milestone 4.

The client provides a development server:

- one physical machine (mobile-class 8-core x86_64 CPU, 16 threads, 14 GiB RAM), Ubuntu 26.04 LTS;
- administered by the client: personal logins for the team (password, maybe without `sudo`), and other people
  log into it too;
- reachable only through the client's Tailscale network, where it is shared into the supervisor's tailnet. It has
  no public IP and no port can be opened to it.

There is still no domain (`upwilling.fr` is not on Cloudflare yet), so ADR-023's edge cannot run anywhere.

## Decision

1. **This server hosts recette only.** Production waits for a server the organization controls by contract, a
   rented VPS (ADR-003). This machine has no contract, no data processing agreement, no uptime commitment and
   shared administrators, and it cannot receive webhooks. **Synthetic data only**, as ADR-021 required.
2. **Same chain as on the laptop, unchanged:** the deploy agent (ADR-024) pulls the `recette` tag, the backup
   project (ADR-026) writes to a local folder, and Funnel (ADR-025) publishes the three recette names. Everything
   is outbound, so neither a public IP nor a firewall change is needed. The image already exists for amd64.
3. **The folder `/srv/upwilling` mirrors `C:\upwilling-server`** (`agent/`, `recette/`, `funnel/`, `backup/`,
   `backups/`), so the compose files' relative paths and the agent's `SERVER_DIR=..` work as they are. It belongs
   to one personal login, the **operator**, mode 750. The stacks' `.env` files have mode 600. `backups/` belongs
   to the backup container's uid 999, mode 700.
4. **Shared-host provisioning:** `provision.sh --shared-host --operator <login>` runs only `docker` (installs
   Docker Engine + Compose from Docker's repository when it is missing, and never touches an existing
   installation) and `layout`. The machine's users, SSH, firewall, fail2ban, updates, swap, time zone and journal
   belong to its owner: those steps are refused on a shared host. `verify.sh --shared-host` checks only our part
   (Docker, the operator's docker group, the folder modes, free disk, no UpWilling port on a public interface) and
   prints the owner's settings for information. It runs without `sudo`.
5. **Recette's data moves by a restore, not a copy:** a fresh backup of the laptop's recette is restored into the
   new recette with `restore.sh apply`. This also serves as the first restore onto another machine, which ADR-021
   and ADR-026 ask for. The same age key pair is kept: it protects synthetic data only, and a second key would
   mean a second secret to keep. Uploaded media is not moved: it was never backed up (disposable, ADR-026). If the
   restore fails, recette starts from the seed instead.
6. **Same public names, so the PO's links keep working:** at cutover the laptop's Funnel stops, its three devices
   are renamed `…-laptop` in the Tailscale console ("Auto-generate from OS hostname" unchecked), and the server's
   Funnel devices take the names `upwilling-recette`, `careerboost-recette`, `admin-recette`. A rollback is the
   same in reverse. `RECETTE_PUBLIC_URL`, the `SITE_URL_*` values and ADR-022 stay as they are.
7. **The laptop is the standby:** its stacks, backups and stopped Funnel stay. Its deploy agent is stopped only
   when the server passes the runbook's "all working" checklist (supervisor, 2026-12-10). Production is still not
   exposed from the laptop either.

## Consequences

- Recette is online whenever the client's machine is, not only while the laptop runs.
- Membership of the docker group is root-equivalent, and the machine's administrators can read anything on it,
  including our `.env` files and the database. This is acceptable for synthetic data and recette secrets only.
  Never put a production secret, a real person's data or a live payment key on this machine.
- Access depends on the client: the machine must stay in their tailnet, with key expiry disabled for it. Their
  `sudo` is needed when the operator does not have it (installing Docker, `chown` to uid 999 for a restore).
- Funnel is in beta with unpublished bandwidth limits (ADR-025): fine for demos and the PO, not for load.
- Backups stay on the same machine as the database until an off-site destination exists (R2, ADR-026 §7).
- The uptime monitor (Task 1.6c) can now target recette's public `/api/version`.
- `infra/server/test/test-in-container.sh 26.04 --shared` tests the shared-host mode in a container.

## Alternatives not chosen

- **Production on this machine too:** see Decision 1.
- **Copying the laptop's Docker volumes:** it would move media too, but it depends on Docker Desktop's volume
  format and skips the restore proof. The database is the only part worth keeping.
- **Starting recette fresh from the seed:** simpler, but it loses the test accounts and content the team has
  entered, and it does not prove a restore. Kept as the fallback.
- **New public names for the server:** the PO and the GitHub variable would need new links, and two sets of
  names would stay in Certificate Transparency logs and bookmarks.
- **Cloudflare Tunnel:** needs the domain in a Cloudflare account (not available yet, as in ADR-025).
- **Running the full ADR-020 provisioning:** it would replace the owner's SSH and firewall settings and lock the
  other users out.

## Revisit when

- The domain is on Cloudflare (ADR-023's edge, or a Cloudflare Tunnel, replaces Funnel), or a VPS is rented for
  production (then decide whether recette follows it, ADR-017), or the client changes how the machine is run.
