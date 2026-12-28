#!/usr/bin/env bash
# Restores one backup into recette (Task 1.6a, ADR-026). Runs once per command, on recette's network, with
# recette's password and a private key a human mounts for the occasion (runbook).
#
#   restore.sh list             the backups at the destination, oldest first
#   restore.sh check <backup>   decrypts it and reads it to the end; changes nothing (the dry run)
#   restore.sh apply <backup>   check, then replace the database of the same name on recette
#
# The server has to say it is recette itself (cluster_name, set in compose.recette.yaml): a wrong network or a wrong
# variable here cannot point this at production. `apply` restores into a scratch database first and replaces the
# real one only after that succeeded, so a bad backup leaves recette as it was.
#
# Runbook: docs/runbooks/backup-restore.md. Test: infra/server/test/smoke-backup.sh
set -euo pipefail

SCRIPT_DIR=$(dirname "$0")
# shellcheck source=SCRIPTDIR/common.sh
. "$SCRIPT_DIR/common.sh"
# shellcheck source=SCRIPTDIR/restore-steps.sh
. "$SCRIPT_DIR/restore-steps.sh"

RESTORE_TARGET=recette

require_restore_target() {
  local cluster
  cluster=$(psql --dbname postgres --no-psqlrc --tuples-only --no-align --command 'SHOW cluster_name')
  [[ $cluster == "$RESTORE_TARGET" ]] ||
    die "refused: this server reports cluster_name '$cluster', and restores only go into $RESTORE_TARGET"
}

apply_backup() {
  require_restore_target
  check_backup "$1"
  restore_into_scratch "$1" "$2"
  log "replacing database $2"
  admin_sql "DROP DATABASE IF EXISTS $2 WITH (FORCE)"
  admin_sql "ALTER DATABASE $SCRATCH_DATABASE RENAME TO $2"
  SCRATCH_DATABASE=
  log "restored $1 into $2 on $RESTORE_TARGET"
}

command=${1:-}
case $command in
  list)
    list_backups
    ;;
  check | apply)
    backup=${2:-}
    # The name reaches rclone and, for its database part, SQL: only this exact shape gets through.
    [[ $backup =~ ^(recette|production)-([a-z][a-z0-9_]*)-[0-9]{8}T[0-9]{6}Z\.dump\.age$ ]] ||
      die "not a backup name: '$backup' (see: restore.sh list)"
    database=${BASH_REMATCH[2]}
    require_identity
    if [[ $command == check ]]; then
      check_backup "$backup"
    else
      apply_backup "$backup" "$database"
    fi
    ;;
  *)
    die "usage: restore.sh list | check <backup> | apply <backup>"
    ;;
esac
