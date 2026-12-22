#!/usr/bin/env bash
# Install the `agy-sandbox` command (alias `ags`): symlinks run.sh into ~/.local/bin and
# ensures that dir is on PATH in ~/.zshrc. Safe to re-run.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="$HOME/.local/bin"
RC="$HOME/.zshrc"

mkdir -p "$BIN"
chmod +x "$DIR/run.sh"
ln -sf "$DIR/run.sh" "$BIN/agy-sandbox"
ln -sf "$DIR/run.sh" "$BIN/ags"

if ! grep -q 'local/bin' "$RC" 2>/dev/null; then
  printf '\nexport PATH="$HOME/.local/bin:$PATH"  # agy-sandbox PATH\n' >> "$RC"
  echo "Added ~/.local/bin to PATH in $RC (run: source $RC)"
fi
echo "Installed: agy-sandbox, ags -> $DIR/run.sh"
