#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SANDBOX_ONLY=false

for arg in "$@"; do
  case "$arg" in
    --sandbox-only)
      SANDBOX_ONLY=true
      ;;
    *)
      echo "Unknown option: $arg" >&2
      echo "Usage: $0 [--sandbox-only]" >&2
      exit 1
      ;;
  esac
done

if [ "$SANDBOX_ONLY" = false ]; then
  echo "Starting application stack (docker-compose.yml)..."
  docker compose -f "${ROOT_DIR}/docker-compose.yml" up -d --build
else
  PROJECT_NAME="$(basename "${ROOT_DIR}")"
  echo "Ensuring shared Docker network 'agent-workspace-net' exists..."
  docker network inspect agent-workspace-net >/dev/null 2>&1 || \
    docker network create \
      --label "com.docker.compose.project=${PROJECT_NAME}" \
      --label "com.docker.compose.network=agent-workspace-net" \
      agent-workspace-net

  echo "Ensuring shared Docker volume 'agent-workspaces' exists..."
  docker volume inspect agent-workspaces >/dev/null 2>&1 || \
    docker volume create \
      --label "com.docker.compose.project=${PROJECT_NAME}" \
      --label "com.docker.compose.volume=agent-workspaces" \
      agent-workspaces
fi

echo "Starting sandbox stack (sandbox/docker-compose.yml)..."
docker compose -f "${ROOT_DIR}/sandbox/docker-compose.yml" up -d --build

echo "Done."
