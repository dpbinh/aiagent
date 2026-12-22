#!/usr/bin/env bash
# Refresh the agent config folder (default ~/works/codes/AI/aiagent/copilot) from ~/.copilot with an allowlist: MCP config, agents, skills, instructions
# and the status line config only. Login state, sessions, history, logs and instructions are never copied.
# mcp-config.json holds MCP API keys: it must stay git-ignored in the target repo.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="${COPILOT_HOME_SRC:-$HOME/.copilot}"
DST="${AGENT_CONFIG_DIR:-$HOME/works/codes/AI/aiagent/copilot}"

[ -d "$SRC" ] || { echo "sync-agent-config: $SRC not found" >&2; exit 1; }
mkdir -p "$DST"
chmod 700 "$DST"

# Files: MCP servers, global instructions, status line script, settings (statusLine, footer,
# disabled MCP servers/skills).
for f in mcp-config.json copilot-instructions.md statusline.sh settings.json; do
  if [ -f "$SRC/$f" ]; then
    install -m 600 "$SRC/$f" "$DST/$f"
  else
    rm -f "$DST/$f"
  fi
done
[ -f "$DST/statusline.sh" ] && chmod 700 "$DST/statusline.sh"

# Directories: mirrored, so removed skills/agents disappear too.
for d in agents skills instructions; do
  if [ -d "$SRC/$d" ]; then
    rsync -a --delete --exclude '.DS_Store' "$SRC/$d/" "$DST/$d/"
  else
    rm -rf "${DST:?}/$d"
  fi
done

echo "agent config synced from $SRC: $(cd "$DST" && ls | tr '\n' ' ')" >&2
