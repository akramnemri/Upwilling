#!/usr/bin/env bash
# Local analytics database (Task 9.2, ADR-044): creates `analytics` and its two roles in the local PostgreSQL, with the very SQL of the
# servers (db-setup in infra/server/compose.base.yaml). Safe to run again. Runbook: docs/runbooks/analytics-database.md
#   docker compose -f infra/local/compose.yaml up -d postgres
#   bash infra/local/create-analytics-database.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

# From the line after <<'ANALYTICS_SQL' to the one before the closing word.
sql=$(sed -n "/<<'ANALYTICS_SQL'/,/^ *ANALYTICS_SQL\$/p" infra/server/compose.base.yaml | sed '1d;$d')
[[ -n $sql ]] || { echo "no ANALYTICS_SQL block in compose.base.yaml" >&2; exit 1; }

# Local-only passwords, for a throwaway database reachable from this machine only.
docker compose -f infra/local/compose.yaml exec -T postgres psql -U app -d app --quiet -v ON_ERROR_STOP=1 \
  -v writer_password=analytics-writer-local-only -v reader_password=analytics-reader-local-only <<<"$sql"
echo "analytics database: ready"
