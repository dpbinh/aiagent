"""Build a writable ~/.copilot from the read-only agent config folder, then exec the command.

- /agent-config (mounted :ro from AI/aiagent/copilot, filled by sync-agent-config.sh) only holds
  mcp-config.json, copilot-instructions.md, instructions/, agents/, skills/, statusline.sh and
  settings.json; all of it is copied in.
- No login state is copied: Copilot authenticates with COPILOT_GITHUB_TOKEN (or GH_TOKEN).
- Rewrites mcp-config.json: only HTTP/SSE servers are kept (sonar-local is dropped); loki,
  jira-readonly and oracle-readonly are pointed at their containers on mcp-net. Their headers
  (API keys) are reused from the synced copy.
"""
import json
import os
import shutil
import sys
from pathlib import Path

SRC = Path("/agent-config")
DST = Path(os.environ["HOME"]) / ".copilot"
DROP = {"sonar-local"}
# mcp-config.json key -> container URL on mcp-net
SERVICES = {
    "loki": os.environ.get("LOKI_MCP_URL", "http://loki-mcp:8000/mcp"),
    "jira-readonly": os.environ.get("JIRA_MCP_URL", "http://jira-mcp:8000/mcp"),
    "oracle-readonly": os.environ.get("ORACLE_MCP_URL", "http://oracle-mcp:8000/mcp"),
}

if not any(os.environ.get(v) for v in ("COPILOT_GITHUB_TOKEN", "GH_TOKEN", "GITHUB_TOKEN")):
    print("entrypoint: no Copilot token set; add COPILOT_GITHUB_TOKEN to .env", file=sys.stderr)

DST.mkdir(parents=True, exist_ok=True)
if SRC.is_dir():
    for item in SRC.iterdir():
        if item.name == "mcp-config.json":
            continue
        target = DST / item.name
        if target.is_dir():
            shutil.rmtree(target)
        if item.is_dir():
            shutil.copytree(item, target, symlinks=True)
        else:
            shutil.copy2(item, target)

    cfg_path = SRC / "mcp-config.json"
    if cfg_path.is_file():
        cfg = json.loads(cfg_path.read_text())
        servers = cfg.get("mcpServers", {})
        kept = {k: v for k, v in servers.items() if k not in DROP and v.get("type") in ("http", "sse")}
        for name, url in SERVICES.items():
            entry = kept.setdefault(name, {"tools": ["*"]})
            entry["type"] = "http"
            entry["url"] = url
        cfg["mcpServers"] = kept
        (DST / "mcp-config.json").write_text(json.dumps(cfg, indent=2))

os.execvp(sys.argv[1], sys.argv[1:])
