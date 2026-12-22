#!/usr/bin/env bash
# Install the `copilot-sandbox` command (aliases `copilot-sanbox`, `cps`): symlinks run.sh into ~/.local/bin and
# ensures that dir is on PATH in ~/.zshrc. Safe to re-run.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="$HOME/.local/bin"
RC="$HOME/.zshrc"

mkdir -p "$BIN"
chmod +x "$DIR/run.sh"
ln -sf "$DIR/run.sh" "$BIN/copilot-sandbox"
ln -sf "$DIR/run.sh" "$BIN/cps"
ln -sf "$DIR/run.sh" "$BIN/copilot-sanbox"

if ! grep -q '# copilot-sandbox PATH' "$RC" 2>/dev/null; then
  printf '\nexport PATH="$HOME/.local/bin:$PATH"  # copilot-sandbox PATH\n' >> "$RC"
  echo "Added ~/.local/bin to PATH in $RC (run: source $RC)"
fi
echo "Installed: copilot-sandbox, copilot-sanbox, cps -> $DIR/run.sh"
