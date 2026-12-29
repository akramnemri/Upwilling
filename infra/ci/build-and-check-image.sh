#!/usr/bin/env bash
# Builds the production image for the runner's own architecture with the commit baked in, then starts it once
# and checks it serves that commit on /api/version (Task 1.5). Used by CI on amd64 and arm64 runners before
# anything is published; also runs locally (Git Bash, Linux, macOS).
#   bash infra/ci/build-and-check-image.sh <image:tag> <40-character commit SHA>
set -euo pipefail

if [[ $# -ne 2 || ! $2 =~ ^[0-9a-f]{40}$ ]]; then
  echo "usage: $0 <image:tag> <40-character commit SHA>" >&2
  exit 2
fi
image=$1
version=$2
container=upwilling-version-check

cd "$(dirname "$0")/../.."

echo "== Building $image ($(uname -m)) for commit $version"
docker build --progress=plain -f apps/web/Dockerfile --build-arg "APP_VERSION=$version" -t "$image" .

echo "== Checking that the image serves its commit"
cleanup() { docker rm -f "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT
# DEPLOY_ENV=local without a role: one process serves the local hosts, enough to read /api/version.
docker run -d --name "$container" -p 127.0.0.1:3000:3000 -e DEPLOY_ENV=local "$image" >/dev/null
body=""
for _ in $(seq 1 30); do
  body=$(curl -s --max-time 2 -H "Host: upwilling.localhost" http://127.0.0.1:3000/api/version || true)
  [[ -n $body ]] && break
  sleep 2
done
if [[ $body == "{\"version\":\"$version\"}" ]]; then
  echo "  ok    /api/version -> $body"
else
  echo "  FAIL  /api/version -> '$body' (expected version $version)"
  docker logs --tail 30 "$container"
  exit 1
fi

echo "== Checking that the image can draw a receipt (ADR-030)"
# Fonts and data files sit next to the bundle, on a read-only file system as in production.
receipt=$(mktemp)
if docker run --rm --read-only --network none --entrypoint node "$image" /app/apps/web/dist/receipt-check.mjs >"$receipt" &&
  [[ $(head -c 5 "$receipt") == "%PDF-" && $(wc -c <"$receipt") -gt 5000 ]]; then
  echo "  ok    a PDF of $(wc -c <"$receipt") bytes"
  rm -f "$receipt"
else
  echo "  FAIL  no usable PDF"
  rm -f "$receipt"
  exit 1
fi

echo "== Checking that the image can draw the sample content (docs/runbooks/sample-content.md)"
# The one command that needs sharp outside Next.js: a missing native file fails here, not on recette.
if docker run --rm --read-only --network none -e DEPLOY_ENV=local --entrypoint node "$image" \
  /app/apps/web/dist/sample-content.mjs check-images; then
  echo "  ok    the images are drawn"
else
  echo "  FAIL  the images cannot be drawn"
  exit 1
fi
