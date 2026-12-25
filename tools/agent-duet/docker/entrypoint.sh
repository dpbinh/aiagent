#!/usr/bin/env bash
set -euo pipefail

mkdir -p "$HOME/.local/bin" "$HOME/.agy-web" "$HOME/.gemini"

if [ ! -x "$HOME/.local/bin/agy" ]; then
  echo "[entrypoint] installing Antigravity CLI..."
  curl -fsSL https://antigravity.google/cli/install.sh | bash || echo "[entrypoint] WARN: agy install failed; open a tab and retry"
else
  echo "[entrypoint] agy already installed at $HOME/.local/bin/agy; skipping install"
fi

# git identity + credentials
[ -n "${GIT_AUTHOR_NAME:-}" ]  && git config --global user.name  "$GIT_AUTHOR_NAME"
[ -n "${GIT_AUTHOR_EMAIL:-}" ] && git config --global user.email "$GIT_AUTHOR_EMAIL"
if [ -n "${GH_TOKEN:-}" ]; then
  git config --global credential.https://github.com.helper \
    '!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f'
else
  git config --global --unset-all credential.https://github.com.helper || true
fi

# SSH key mounted read-only at /run/ssh -> copy with correct perms (ssh refuses group/world-readable keys)
if [ -d /run/ssh ]; then
  mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh"
  for f in /run/ssh/*; do
    [ -e "$f" ] || continue
    [ -d "$f" ] && continue
    base="$(basename "$f")"
    [ "$base" = ".gitkeep" ] && continue
    if [ ! -r "$f" ]; then
      echo "[entrypoint] WARN: /run/ssh/$base is not readable by $(id -un); skipping" >&2
      continue
    fi
    if cp -f "$f" "$HOME/.ssh/$base"; then
      case "$base" in
        *.pub|config|known_hosts)
          chmod 644 "$HOME/.ssh/$base"
          ;;
        *)
          chmod 600 "$HOME/.ssh/$base"
          ;;
      esac
    else
      echo "[entrypoint] WARN: failed to copy /run/ssh/$base" >&2
    fi
  done
  if [ ! -f "$HOME/.ssh/known_hosts" ] || ! grep -q "github.com" "$HOME/.ssh/known_hosts" 2>/dev/null; then
    ssh-keyscan -T 5 -t ed25519 github.com >> "$HOME/.ssh/known_hosts" 2>/dev/null || true
  fi
fi

exec "$@"
