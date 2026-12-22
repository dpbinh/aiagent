#!/usr/bin/env bash
# Start the Copilot CLI sandbox and drop into `copilot`.
#   run.sh [copilot args...]     e.g. run.sh --resume
#   run.sh --shell               open bash instead of copilot
# Ensures podman machine, the mcp-net network and the jira/oracle/loki MCP stacks are up,
# syncs AI/aiagent/copilot from ~/.copilot, builds the image on first run, and opens in the current dir when it is inside CODES_ROOT.
set -euo pipefail
CALLER_PWD="$PWD"

SCRIPT="${BASH_SOURCE[0]}"
while [ -L "$SCRIPT" ]; do
  link="$(readlink "$SCRIPT")"
  case "$link" in /*) SCRIPT="$link" ;; *) SCRIPT="$(dirname "$SCRIPT")/$link" ;; esac
done
DIR="$(cd "$(dirname "$SCRIPT")" && pwd)"
CODES_ROOT="$HOME/works/codes"   # must match the volume mount in docker-compose.yml
STACKS_DIR="${MCP_STACKS_DIR:-$CODES_ROOT/AI}"   # where jira-mcp, oracle-mcp, loki-mcp live
MCP_STACKS=(jira-mcp oracle-mcp loki-mcp)

log() { printf '\033[36m[sandbox]\033[0m %s\n' "$*" >&2; }

if [ "$(podman machine inspect --format '{{.State}}' 2>/dev/null)" != "running" ]; then
  log "starting podman machine"
  podman machine start >/dev/null
fi

podman network exists mcp-net || { log "creating network mcp-net"; podman network create mcp-net >/dev/null; }

started=()
for s in "${MCP_STACKS[@]}"; do
  if [ "$(podman container inspect -f '{{.State.Running}}' "$s" 2>/dev/null)" != "true" ]; then
    log "starting $s"
    (cd "$STACKS_DIR/$s" && podman-compose up -d >/dev/null)
    started+=("$s")
  fi
done

env_has() { [ -f "$DIR/.env" ] && grep -Eq "^$1=.+" "$DIR/.env"; }
if [ -z "${COPILOT_GITHUB_TOKEN:-}" ] && ! env_has COPILOT_GITHUB_TOKEN; then
  if [ -n "${GH_TOKEN:-}" ]; then
    COPILOT_GITHUB_TOKEN="$GH_TOKEN"
  elif command -v gh >/dev/null; then
    COPILOT_GITHUB_TOKEN="$(gh auth token 2>/dev/null || true)"
  fi
  export COPILOT_GITHUB_TOKEN="${COPILOT_GITHUB_TOKEN:-}"
fi
if [ -z "${LOKI_MCP_API_KEY:-}" ] && ! env_has LOKI_MCP_API_KEY && [ -f "$STACKS_DIR/loki-mcp/.env" ]; then
  LOKI_MCP_API_KEY="$(sed -n 's/^MCP_API_KEY=//p' "$STACKS_DIR/loki-mcp/.env" | head -1)"
  export LOKI_MCP_API_KEY
fi

cd "$DIR"
"$DIR/sync-agent-config.sh"
podman image exists copilot-sandbox:latest || { log "building image (first run, takes a while)"; podman-compose build; }

for s in ${started[@]+"${started[@]}"}; do
  case "$s" in
    jira-mcp)   log "jira-mcp restarted: log in at http://127.0.0.1:8002/ui" ;;
    oracle-mcp) log "oracle-mcp restarted: log in at http://127.0.0.1:8003/ui" ;;
  esac
done

workdir=()
case "$CALLER_PWD/" in "$CODES_ROOT"/*) workdir=(-w "$CALLER_PWD") ;; esac

cmd=(copilot --no-mouse "$@")   # no mouse capture, so the host terminal can select/copy text directly
[ "${1:-}" = "--shell" ] && cmd=(bash)

exec podman-compose run --rm --name "copilot-sandbox-$$" ${workdir[@]+"${workdir[@]}"} copilot "${cmd[@]}"
