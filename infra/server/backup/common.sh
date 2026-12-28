# shellcheck shell=bash
# Shared by backup.sh, restore.sh and restore-production.sh. Settings come from the stack's .env and backup/.env (compose.backup.yaml).

LOG_SCOPE=$(basename "$0" .sh)

log() { printf '%s [%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$LOG_SCOPE" "$1"; }

die() {
  log "$1" >&2
  exit 1
}

[[ -n ${POSTGRES_PASSWORD:-} ]] || die "POSTGRES_PASSWORD is missing: it comes from the stack's .env"
[[ -n ${BACKUP_DESTINATION:-} ]] || die "BACKUP_DESTINATION is missing (see .env.backup.example)"

# `postgres` is the database's service name on the stack's network. The superuser, until Task 3.1 adds roles.
export PGHOST=postgres PGUSER=postgres PGPASSWORD=$POSTGRES_PASSWORD PGCONNECT_TIMEOUT=10

# The public key new backups are encrypted to.
require_age_recipient() {
  [[ ${BACKUP_AGE_RECIPIENT:-} == age1* ]] || die "BACKUP_AGE_RECIPIENT must be an age public key (age1...)"
}

# take_backup <database>: one new encrypted backup of $BACKUP_STACK. Its name is then in LAST_BACKUP.
LAST_BACKUP=
take_backup() {
  local name partial
  name="$BACKUP_STACK-$1-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
  partial="$BACKUP_DESTINATION/$name.uploading"
  log "backing up $1"
  # pipefail: a pg_dump that dies halfway must not look like a short, successful upload.
  if pg_dump --dbname "$1" --format custom |
    age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" |
    rclone rcat "$partial" && rclone moveto "$partial" "$BACKUP_DESTINATION/$name"; then
    # shellcheck disable=SC2034 # Read by restore-production.sh.
    LAST_BACKUP=$name
    log "backed up $1 as $name"
    return 0
  fi
  rclone deletefile "$partial" 2>/dev/null || log "$name.uploading was not removed (retention will remove it)"
  return 1
}
