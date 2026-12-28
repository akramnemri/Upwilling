#!/usr/bin/env bash
# Restores PRODUCTION's database after data was lost or damaged. Never started by anything but a human, with its own
# compose file (compose.restore-production.yaml), its own network and a private key mounted for the occasion.
#
#   restore-production.sh list                     production's backups, and the databases earlier restores set aside
#   restore-production.sh check <backup>           decrypts it and reads it to the end; changes nothing
#   restore-production.sh apply <backup>           the restore
#   restore-production.sh apply-without-copy <backup>   the same when the current database is too damaged to be copied
#   restore-production.sh undo <kept database>     puts a database set aside back in place
#   restore-production.sh forget <kept database>   deletes a database set aside, for good
#
# `apply`, in this order: this server is production; the backup is production's and readable to its last byte; no
# application runs; the human types `production`; an encrypted copy of the current database goes to the destination
# and is read back; the backup is loaded into a scratch database; the two are exchanged in one transaction.
# The current database is renamed, never deleted: `undo` takes seconds. Any failure before the exchange leaves
# production as it was.
#
# Runbook: docs/runbooks/restore-production.md. Test: infra/server/test/smoke-backup.sh
set -euo pipefail

SCRIPT_DIR=$(dirname "$0")
# shellcheck source=SCRIPTDIR/common.sh
. "$SCRIPT_DIR/common.sh"
# shellcheck source=SCRIPTDIR/restore-steps.sh
. "$SCRIPT_DIR/restore-steps.sh"

STACK=production
# Every service of compose.production.yaml that uses the database (the smoke test compares the two lists).
APPLICATIONS="web-upwilling web-careerboost cms worker"

query() {
  psql --dbname postgres --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 --command "$1"
}

database_exists() { [[ $(query "SELECT 1 FROM pg_database WHERE datname = '$1'") == 1 ]]; }

require_production() {
  local cluster
  [[ ${BACKUP_STACK:-} == "$STACK" ]] || die "refused: BACKUP_STACK is '${BACKUP_STACK:-}', not $STACK"
  cluster=$(query 'SHOW cluster_name')
  [[ $cluster == "$STACK" ]] ||
    die "refused: this server reports cluster_name '$cluster'; this command only restores $STACK"
}

# Docker gives a service's name an address only while its container runs. An idle application holds no connection,
# so the connections alone would not show it. The final dot keeps the host's own DNS suffixes out.
# Docker answers at once for a running container; a stopped one's name goes to the Internet's DNS: 2 seconds at most.
require_applications_stopped() {
  local name running="" clients
  for name in $APPLICATIONS; do
    if RES_OPTIONS="timeout:2 attempts:1" getent ahostsv4 "$name." >/dev/null; then running+=" $name"; fi
  done
  [[ -z $running ]] || die "refused: still running:$running. Stop the applications first (runbook, step 3)"
  clients=$(query "SELECT string_agg(DISTINCT coalesce(nullif(application_name, ''), usename), ', ')
    FROM pg_stat_activity WHERE backend_type = 'client backend' AND datname = '$1'")
  [[ -z $clients ]] || die "refused: the database is in use by: $clients. Wait or stop it, then try again"
}

# confirm <what is about to happen>
confirm() {
  local answer=""
  printf '\n%s\nType the name of the stack to continue (anything else stops): ' "$1"
  read -r answer || true
  printf '\n'
  [[ ${answer%$'\r'} == "$STACK" ]] || die "stopped: nothing was changed"
}

safety_copy() {
  if ! database_exists "$1"; then
    log "there is no database $1 to copy"
    return 0
  fi
  take_backup "$1" ||
    die "no safety copy, so nothing was changed. If the database itself is unreadable: apply-without-copy (runbook)"
  check_backup "$LAST_BACKUP" || die "the safety copy cannot be read back, so nothing was changed"
  log "SAFETY COPY: $LAST_BACKUP"
}

# put_in_place <new database> <database>: exchanges them in one transaction, which fails, changing nothing, if
# anybody is connected. The replaced database stays as <database>_before_<UTC time>.
put_in_place() {
  local kept
  kept="$2_before_$(date -u +%Y%m%d_%H%M%S)"
  if database_exists "$2"; then
    psql --dbname postgres --no-psqlrc --quiet --set ON_ERROR_STOP=1 --single-transaction \
      --command "ALTER DATABASE $2 RENAME TO $kept" --command "ALTER DATABASE $1 RENAME TO $2"
    log "KEPT: the replaced database is now $kept (to go back: undo $kept)"
  else
    admin_sql "ALTER DATABASE $1 RENAME TO $2"
  fi
}

# apply <backup> <database> <copy|no-copy>
apply() {
  local warning
  check_backup "$1"
  # Without the role, the restored tables would belong to the superuser and the applications could not read them.
  [[ $(query "SELECT 1 FROM pg_roles WHERE rolname = 'app'") == 1 ]] ||
    die "refused: this server has no role 'app' yet: let a deployment prepare the database first (runbook)"
  require_applications_stopped "$2"
  warning="PRODUCTION's database '$2' goes back to $1 (time in UTC). It is now $(date -u +%Y%m%dT%H%M%SZ): what was entered since then disappears from the sites."
  [[ $3 == copy ]] || warning+=$'\nNO encrypted copy of the current database will be made: it is only set aside on this server.'
  confirm "$warning"
  if [[ $3 == copy ]]; then safety_copy "$2"; fi
  restore_into_scratch "$1" "$2"
  # Minutes have passed: somebody may have started them again.
  require_applications_stopped "$2"
  put_in_place "$SCRATCH_DATABASE" "$2"
  SCRATCH_DATABASE=
  log "restored $1 into $2 on $STACK. The applications are still stopped: go on with the runbook"
}

undo() {
  require_applications_stopped "$2"
  confirm "PRODUCTION's database '$2' is replaced by '$1'. The current one is set aside, not deleted."
  put_in_place "$1" "$2"
  log "$1 is $2 again on $STACK. The applications are still stopped: go on with the runbook"
}

forget() {
  confirm "'$1' is deleted from PRODUCTION's server for good. The sites do not use it."
  admin_sql "DROP DATABASE $1"
  log "deleted $1"
}

usage="usage: restore-production.sh list | check <backup> | apply <backup> | apply-without-copy <backup> | undo <kept database> | forget <kept database>"
command=${1:-}
target=${2:-}
case $command in
  list)
    require_production
    backups=$(list_backups)
    grep " $STACK-" <<<"$backups" || log "no backup of $STACK at the destination"
    query "SELECT 'kept database: ' || datname FROM pg_database WHERE datname ~ '_before_[0-9]{8}_[0-9]{6}\$' ORDER BY datname"
    ;;
  check | apply | apply-without-copy)
    # The name reaches rclone and, for its database part, SQL. Recette's backups never go into production.
    [[ $target =~ ^production-([a-z][a-z0-9_]*)-[0-9]{8}T[0-9]{6}Z\.dump\.age$ ]] ||
      die "not the name of a production backup: '$target' (see: list)"
    database=${BASH_REMATCH[1]}
    require_identity
    require_production
    require_age_recipient
    case $command in
      check) check_backup "$target" ;;
      apply) apply "$target" "$database" copy ;;
      apply-without-copy) apply "$target" "$database" no-copy ;;
    esac
    ;;
  undo | forget)
    [[ $target =~ ^([a-z][a-z0-9_]*)_before_[0-9]{8}_[0-9]{6}$ ]] ||
      die "not the name of a kept database: '$target' (see: list)"
    database=${BASH_REMATCH[1]}
    require_production
    database_exists "$target" || die "there is no database $target (see: list)"
    if [[ $command == undo ]]; then undo "$target" "$database"; else forget "$target"; fi
    ;;
  *)
    die "$usage"
    ;;
esac
