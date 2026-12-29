# shellcheck shell=bash
# Steps shared by restore.sh (recette) and restore-production.sh: reading a backup and loading it into a scratch
# database. Neither step touches the real database. Sourced after common.sh.

IDENTITY=/run/secrets/age-identity
# Set once the scratch database exists, so the exit trap only removes what this run created.
SCRATCH_DATABASE=

require_identity() {
  [[ -f $IDENTITY ]] || die "no private key at $IDENTITY (see the runbook)"
}

list_backups() {
  rclone lsf "$BACKUP_DESTINATION" --files-only --use-server-modtime --include '/*.dump.age' \
    --format tsp --separator ' ' | sort
}

decrypt_backup() {
  rclone cat "$BACKUP_DESTINATION/$1" | age --decrypt --identity "$IDENTITY"
}

admin_sql() {
  psql --dbname postgres --no-psqlrc --quiet --set ON_ERROR_STOP=1 --command "$1"
}

drop_scratch_database() {
  if [[ -n $SCRATCH_DATABASE ]]; then
    admin_sql "DROP DATABASE IF EXISTS $SCRATCH_DATABASE WITH (FORCE)"
  fi
}

check_backup() {
  local contents tables
  # pg_restore stops after the table of contents; `cat` reads on so age authenticates the file to its last byte.
  # `|| return` counts where a caller handles the failure itself: `set -e` is off there.
  contents=$(decrypt_backup "$1" | { pg_restore --list && cat >/dev/null; }) || return 1
  tables=$(grep -c ' TABLE DATA ' <<<"$contents" || true)
  log "$1 is complete and readable: $tables table(s) with data"
}

# restore_into_scratch <backup> <database>: leaves the data in $SCRATCH_DATABASE; the caller puts it in place.
restore_into_scratch() {
  local app_role owner_options
  log "restoring $1 into a scratch database"
  trap drop_scratch_database EXIT
  SCRATCH_DATABASE="$2_incoming"
  drop_scratch_database
  # --no-owner: the dump's owners are ignored. When the application's role `app` exists (db-setup, Task 3.1b),
  # the database and every restored object belong to it, as after a normal deploy; otherwise to the superuser.
  owner_options=()
  app_role=$(psql --dbname postgres --no-psqlrc --tuples-only --no-align \
    --command "SELECT 1 FROM pg_roles WHERE rolname = 'app'")
  if [[ $app_role == 1 ]]; then
    admin_sql "CREATE DATABASE $SCRATCH_DATABASE OWNER app"
    owner_options=(--role=app)
  else
    admin_sql "CREATE DATABASE $SCRATCH_DATABASE"
  fi
  # A new database lets every role connect: the analyst's (ADR-044) must stay out of the application's.
  admin_sql "REVOKE CONNECT, TEMPORARY ON DATABASE $SCRATCH_DATABASE FROM PUBLIC"
  decrypt_backup "$1" |
    pg_restore --dbname "$SCRATCH_DATABASE" --no-owner --no-privileges --single-transaction "${owner_options[@]}"
}
