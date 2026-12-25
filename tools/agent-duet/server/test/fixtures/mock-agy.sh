#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ "${1:-}" == "models" ]]; then
  cat "$DIR/models.txt"
  exit 0
fi

if [[ "${1:-}" == "conversations" && "${2:-}" == "list" ]]; then
  cat "$DIR/conversations.txt"
  exit 0
fi

echo "MOCK AGY $*"

if [[ "${MOCK_AGY_EXIT:-}" == "1" || "${1:-}" == "--exit-now" ]]; then
  exit 0
fi

while IFS= read -r line; do
  if [[ "$line" == "exit" ]]; then
    exit 0
  fi
  echo "$line"
done
