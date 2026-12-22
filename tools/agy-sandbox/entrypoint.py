"""Install the read-only /agent-config into ~/.gemini, prepare settings.json, then exec the command.

Config mapping (copied on every start, so the mount stays read-only):
- skills/                  -> ~/.gemini/config/skills
- agents/                  -> ~/.gemini/config/agents
- copilot-instructions.md  -> ~/.gemini/GEMINI.md (also GEMINI.md / AGENTS.md if present)
- mcp_config.json          -> ~/.gemini/config/mcp_config.json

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

settings_path = Path(os.environ["HOME"]) / ".gemini" / "antigravity-cli" / "settings.json"
settings_path.parent.mkdir(parents=True, exist_ok=True)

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
settings_path.write_text(json.dumps(settings, indent=2))

os.execvp(sys.argv[1], sys.argv[1:])
