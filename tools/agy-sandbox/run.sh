#!/usr/bin/env bash
# Start the Antigravity CLI sandbox and drop into `agy --dangerously-skip-permissions`.
#   run.sh [agy args...]     e.g. run.sh --resume
#   run.sh --shell           open bash instead of agy
# Ensures the podman machine is running, builds the image on first run, and opens in the
# current dir when it is inside CODES_ROOT.
set -euo pipefail
CALLER_PWD="$PWD"

SCRIPT="${BASH_SOURCE[0]}"
while [ -L "$SCRIPT" ]; do
  link="$(readlink "$SCRIPT")"
  case "$link" in /*) SCRIPT="$link" ;; *) SCRIPT="$(dirname "$SCRIPT")/$link" ;; esac
done
DIR="$(cd "$(dirname "$SCRIPT")" && pwd)"
CODES_ROOT="$HOME/works/codes/AI/workspace"   # must match the volume mount in docker-compose.yml

log() { printf '\033[36m[sandbox]\033[0m %s\n' "$*" >&2; }

if [ "$(podman machine inspect --format '{{.State}}' 2>/dev/null)" != "running" ]; then
  log "starting podman machine"
  podman machine start >/dev/null
fi

cd "$DIR"
podman image exists agy-sandbox:latest || { log "building image (first run, takes a while)"; podman-compose build; }

workdir=()
case "$CALLER_PWD/" in "$CODES_ROOT"/*) workdir=(-w "$CALLER_PWD") ;; esac

cmd=(agy --dangerously-skip-permissions "$@")
[ "${1:-}" = "--shell" ] && cmd=(bash)

exec podman-compose run --rm --name "agy-sandbox-$$" ${workdir[@]+"${workdir[@]}"} agy "${cmd[@]}"
