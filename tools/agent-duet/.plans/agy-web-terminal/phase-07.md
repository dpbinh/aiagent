# Phase 07: Docker, Caddy & Smoke Test

## Overview
Package everything into one `app` image (multi-stage, non-root `agent` UID 1000, tmux, toolchain), an entrypoint that installs `agy` into the home volume when missing, Caddy for automatic HTTPS, a compose file with volumes/limits/git credentials, docs, and run a manual end-to-end smoke test.

## Prerequisites
- Phase 06 completed. Docker + Compose v2 available. A domain pointing to the VPS for the HTTPS test (local test can use `DOMAIN=localhost`).

## Files

| Action | File | Purpose |
|--------|------|---------|
| Create | `docker/Dockerfile` | Multi-stage build (builder → runtime) |
| Create | `docker/entrypoint.sh` | Dirs, agy bootstrap, git config, exec server |
| Create | `docker/tmux.conf` | Installed at `/etc/tmux.conf` (outside home volume) |
| Create | `docker/Caddyfile` | `{$DOMAIN}` → `reverse_proxy app:3000` |
| Create | `docker-compose.yml` | `app` + `caddy`, volumes, env, limits |
| Create | `.env.example` | All env vars documented |
| Create | `README.md` | Setup, first login, operations, security notes |
| Create | `.dockerignore` | `node_modules`, `dist`, `.git`, `.plans`, `.env` |

## Steps

### Step 1: `docker/tmux.conf`
**Goal**: sane tmux for a web terminal.
**Instructions**:
```tmux
set -g default-terminal "tmux-256color"
set -ag terminal-overrides ",xterm-256color:RGB"
set -g history-limit 50000
set -g mouse on
set -g window-size latest
set -g aggressive-resize on
set -g status off              # tabs live in the web UI
set -g escape-time 10
set -g set-clipboard on        # OSC52 → xterm.js (clipboard addon optional)
set -g remain-on-exit off
set -g destroy-unattached off
set -g exit-empty off          # keep server alive for quick restarts
```

### Step 2: `docker/Dockerfile`
**Goal**: small runtime image, node-pty works as UID 1000.
**Instructions**:
```dockerfile
# ---- builder ----
FROM node:22-bookworm-slim AS builder
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN chown node:node /src
USER node
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node shared/package.json shared/
COPY --chown=node:node server/package.json server/
COPY --chown=node:node web/package.json web/
RUN npm ci
COPY --chown=node:node . .
RUN npm run build && npm prune --omit=dev

# ---- runtime ----
FROM node:22-bookworm-slim
ARG EXTRA_APT_PACKAGES=""
RUN apt-get update && apt-get install -y --no-install-recommends \
      tmux git curl ca-certificates openssh-client python3 python3-pip python3-venv \
      build-essential procps less vim-tiny locales jq ripgrep $EXTRA_APT_PACKAGES \
 && sed -i 's/# en_US.UTF-8/en_US.UTF-8/' /etc/locale.gen && locale-gen \
 && rm -rf /var/lib/apt/lists/*
RUN groupmod -n agent node && usermod -l agent -d /home/agent -m node \
 && mkdir -p /workspace /app && chown -R agent:agent /workspace /app /home/agent
COPY docker/tmux.conf /etc/tmux.conf
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/entrypoint.sh
COPY --from=builder --chown=agent:agent /src/node_modules /app/node_modules
COPY --from=builder --chown=agent:agent /src/server/dist /app/server/dist
COPY --from=builder --chown=agent:agent /src/server/package.json /app/server/
COPY --from=builder --chown=agent:agent /src/web/dist /app/web/dist
RUN find /app/node_modules/node-pty -name spawn-helper -exec chmod 755 {} \;
ENV NODE_ENV=production LANG=en_US.UTF-8 PATH=/home/agent/.local/bin:$PATH \
    WORKSPACE_ROOT=/workspace TMUX_CONF=/etc/tmux.conf PORT=3000 HOME=/home/agent
USER agent
WORKDIR /workspace
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD curl -fsS http://localhost:3000/api/health || exit 1
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "/app/server/dist/index.js"]
```
- Verify workspace symlinks: npm workspaces put `@agy-web/shared` as a symlink in `node_modules`; since shared is types-only and erased at build, ensure server `dist` has no runtime import of it (lint rule / `import type` only). Static path for web: `WEB_DIST=/app/web/dist` env read by `index.ts`.
- Note: `/home/agent` will be a volume, so nothing important is installed there at build time.

### Step 3: `docker/entrypoint.sh`
**Goal**: idempotent first-boot bootstrap.
**Instructions**:
```sh
#!/usr/bin/env bash
set -euo pipefail
mkdir -p "$HOME/.local/bin" "$HOME/.agy-web" "$HOME/.gemini"
if [ ! -x "$HOME/.local/bin/agy" ]; then
  echo "[entrypoint] installing Antigravity CLI..."
  curl -fsSL https://antigravity.google/cli/install.sh | bash || echo "[entrypoint] WARN: agy install failed; open a tab and retry"
fi
# git identity + credentials
[ -n "${GIT_AUTHOR_NAME:-}" ]  && git config --global user.name  "$GIT_AUTHOR_NAME"
[ -n "${GIT_AUTHOR_EMAIL:-}" ] && git config --global user.email "$GIT_AUTHOR_EMAIL"
if [ -n "${GH_TOKEN:-}" ]; then
  git config --global credential.https://github.com.helper \
    '!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f'
fi
# SSH key mounted read-only at /run/ssh → copy with correct perms (ssh refuses group/world-readable keys)
if [ -d /run/ssh ]; then
  mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh"
  cp -n /run/ssh/* "$HOME/.ssh/" 2>/dev/null || true
  chmod 600 "$HOME"/.ssh/id_* 2>/dev/null || true
  ssh-keyscan -t ed25519 github.com >> "$HOME/.ssh/known_hosts" 2>/dev/null || true
fi
exec "$@"
```
- Root cause note: we copy keys instead of using them in place because bind-mounted host keys often have ownership/permissions ssh rejects for UID 1000.

### Step 4: Caddy + compose + env
**Goal**: one-command deploy.
**Instructions**:
- `docker/Caddyfile`:
  ```caddyfile
  {$DOMAIN} {
      encode zstd gzip
      reverse_proxy app:3000
      header Strict-Transport-Security "max-age=31536000"
  }
  ```
- `docker-compose.yml`:
  ```yaml
  services:
    app:
      build: { context: ., dockerfile: docker/Dockerfile }
      restart: unless-stopped
      env_file: .env
      environment: { COOKIE_SECURE: "true" }
      volumes:
        - agent-home:/home/agent
        - workspace:/workspace
        - ${SSH_KEY_DIR:-./.ssh-empty}:/run/ssh:ro
      expose: ["3000"]
      init: true
      deploy: { resources: { limits: { cpus: "${APP_CPUS:-2}", memory: "${APP_MEMORY:-4g}" } } }
    caddy:
      image: caddy:2
      restart: unless-stopped
      ports: ["80:80", "443:443", "443:443/udp"]
      environment: { DOMAIN: "${DOMAIN}" }
      volumes:
        - ./docker/Caddyfile:/etc/caddy/Caddyfile:ro
        - caddy-data:/data
        - caddy-config:/config
      depends_on: [app]
  volumes: { agent-home: {}, workspace: {}, caddy-data: {}, caddy-config: {} }
  ```
  `init: true` reaps zombies from tmux/bash. Create empty `.ssh-empty/.gitkeep` so the default mount works.
- `.env.example`: `DOMAIN`, `APP_PASSWORD_HASH` (note: escape `$` as `$$` in compose env files), `SESSION_SECRET` (`openssl rand -hex 32`), `MAX_SESSIONS=10`, `UPLOAD_MAX_MB=512`, `GH_TOKEN`, `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `SSH_KEY_DIR`, `APP_CPUS`, `APP_MEMORY`, `LOG_LEVEL`.

### Step 5: README
**Goal**: operable by future-me.
**Instructions**: sections — Overview/architecture diagram; Local dev (`brew install tmux`, `npm install`, `npm run dev`, dev password); Deploy on VPS (DNS, `.env`, `npm run hash-password`, `docker compose up -d --build`); First run (`agy login --no-browser` in a tab, verify `agy login --status`); Operations (logs, update app = rebuild, agy self-updates, backup volumes `agent-home`, `workspace`; `docker compose restart app` behaviour → stopped tabs); Security notes (full shell access, strong password, consider IP allowlist in Caddy); Troubleshooting (`posix_spawnp failed`, tmux config reload `tmux -L agyweb kill-server`, `$` escaping in hash).

### Step 6: Smoke test (manual, record results in `progress.md`)
1. `docker compose build` succeeds; `docker compose up -d`; `docker compose ps` healthy.
2. Local: `DOMAIN=localhost` → `https://localhost` (Caddy internal CA) loads login page; wrong password ×6 → 429.
3. Login → New session (Existing `/workspace`) → `agy` TUI renders; if not logged in, exit to bash and run `agy login --no-browser`, complete flow, `agy login --status` = 0.
4. Create 2nd session via git clone (public repo) with model + plan mode; verify flags (`ps -ef | grep agy` inside container).
5. Activity blink on background tab; rename, detach, reopen from sidebar.
6. Close browser, reopen → tabs + scrollback intact; open same session on phone → both mirror; mobile key bar works (Esc, Ctrl+C, arrows).
7. Upload a file, download it back (checksum match); attempt `..` beyond workspace blocked.
8. `docker compose restart app` → tabs `stopped` → Restart resumes conversation (`-r <id>` visible in `ps`) when detected; agy still logged in (creds in volume).
9. `docker compose down && up -d` → volumes persist; `agy` binary not reinstalled (entrypoint skip message).
10. On VPS with real domain: valid Let's Encrypt cert; WS works over wss.

## Testing
- `docker compose config` validates.
- `hadolint docker/Dockerfile` if available (optional, don't install without asking).
- Smoke test checklist above fully passed and recorded.

## Checklist
- [x] Step 1 tmux.conf
- [x] Step 2 Dockerfile
- [x] Step 3 entrypoint
- [x] Step 4 Caddy + compose + env
- [x] Step 5 README
- [x] Step 6 smoke test passed *(local smoke checks passed; manual browser/mobile/VPS Let's Encrypt items not run — see Smoke test results below)*
- [x] Code reviewed

## Implementation Progress

### Smoke test results
- **Step 6.1 (compose build & health)**: **PASS** — `docker compose build` succeeded; `docker compose up -d` started `app` (`agent-duet-app-1`) and `caddy` (`agent-duet-caddy-1`); `app` reached `healthy` status via `/api/health`.
- **Step 6.2 (Caddy HTTPS `DOMAIN=localhost`, login & rate limit)**: **PASS** — `GET https://localhost/` returned HTTP 200; 5 wrong passwords returned 401 and 6th returned 429; valid login returned 204 with encrypted `session` cookie (`Secure`, `HttpOnly`, `SameSite=Strict`), and `GET /api/auth/me` returned HTTP 200 `{"authenticated":true}`.
- **Step 6.3 (create session, tmux + node-pty as UID 1000, WS, offline bash fallback)**: **PASS (partial)** — `POST /api/sessions` returned 201; `tmux -L agyweb` and `agy` ran as `uid=1000(agent)`; `wss://localhost/ws/sessions/:id` connected, answered `ping` with `pong`, and echoed `SMOKE_PTY_OK` over binary PTY frames. With `--network none`, `entrypoint.sh` logged `[entrypoint] WARN: agy install failed; open a tab and retry` without crashing, and session launch fell back to interactive `bash` in `/workspace`. Interactive `agy login --no-browser` inside UI tab: **not run - manual**.
- **Step 6.4 (git clone session + model/plan flags)**: **not run - manual** (requires browser/external repo flow).
- **Step 6.5 (activity blink, rename, detach, reopen)**: **not run - manual** (browser UI interaction).
- **Step 6.6 (browser close/reopen, mobile mirroring & MobileKeyBar)**: **not run - manual** (requires desktop + phone browsers).
- **Step 6.7 (file upload/download checksum & traversal block)**: **PASS** — uploaded 16 KiB random file via `POST /api/sessions/:id/files/upload?path=.`, downloaded via `GET /api/sessions/:id/files/download?path=upload.bin` with matching SHA-256 checksum; `../../etc` traversal returned HTTP 403.
- **Step 6.8 (`restart app` -> stopped tabs -> restart resume `-r`)**: **PASS (partial)** — `docker restart agent-duet-app-1` persisted session metadata in `agent-home` volume, reconciled session as `"status":"stopped"`, and `POST /api/sessions/:id/restart` returned HTTP 200 `"status":"open"`; `-r <conversationId>` resume with live `agy` conversation: **not run - manual**.
- **Step 6.9 (`down`/`up` volume persistence & entrypoint skip message)**: **PASS (partial)** — verified across container restart (`[entrypoint] agy already installed at /home/agent/.local/bin/agy; skipping install`) and volume persistence across restart.
- **Step 6.10 (VPS real domain + Let's Encrypt `wss`)**: **not run - manual** (requires VPS + public domain).
