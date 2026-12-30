"""Install the read-only /agent-config into ~/.gemini, prepare settings.json, then exec the command.

Config mapping (copied on every start, so the mount stays read-only):
- skills/                  -> ~/.gemini/config/skills
- agents/                  -> ~/.gemini/config/agents
- copilot-instructions.md  -> ~/.gemini/GEMINI.md (also GEMINI.md / AGENTS.md if present)
- mcp_config.json          -> ~/.gemini/config/mcp_config.json
- statusline.sh            -> ~/.gemini/antigravity-cli/statusline.sh (and configures settings.json)

Auth:
- GEMINI_API_KEY set: modelProvider is set to "gemini" (the CLI ignores the key otherwise).
- Not set: the CLI uses the account login persisted in the agy-state volume
  (first time: run `run.sh --shell`, then `agy login --no-browser`).
"""
import json
import os
import shutil
import sys
from pathlib import Path

SRC = Path("/agent-config")
GEMINI = Path(os.environ["HOME"]) / ".gemini"
CONFIG = GEMINI / "config"

CONFIG.mkdir(parents=True, exist_ok=True)
for d in ("skills", "agents"):
    if (SRC / d).is_dir():
        shutil.rmtree(CONFIG / d, ignore_errors=True)
        shutil.copytree(SRC / d, CONFIG / d, symlinks=True)
for name, dest in (
    ("copilot-instructions.md", GEMINI / "GEMINI.md"),
    ("GEMINI.md", GEMINI / "GEMINI.md"),
    ("AGENTS.md", GEMINI / "AGENTS.md"),
    ("mcp_config.json", CONFIG / "mcp_config.json"),
):
    if (SRC / name).is_file():
        shutil.copy2(SRC / name, dest)

cli_dir = GEMINI / "antigravity-cli"
cli_dir.mkdir(parents=True, exist_ok=True)
statusline_src = SRC / "statusline.sh"
statusline_dest = cli_dir / "statusline.sh"
if statusline_src.is_file():
    shutil.copy2(statusline_src, statusline_dest)
    statusline_dest.chmod(0o755)

settings_path = cli_dir / "settings.json"

settings = {}
if settings_path.is_file():
    try:
        settings = json.loads(settings_path.read_text())
    except json.JSONDecodeError:
        settings = {}

if os.environ.get("GEMINI_API_KEY"):
    settings["modelProvider"] = "gemini"
else:
    settings.pop("modelProvider", None)

if statusline_dest.is_file():
    settings.setdefault(
        "statusLine",
        {
            "type": "command",
            "command": str(statusline_dest),
            "enabled": True,
        },
    )

settings_path.write_text(json.dumps(settings, indent=2))

os.execvp(sys.argv[1], sys.argv[1:])
