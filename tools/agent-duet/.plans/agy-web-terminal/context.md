# Context: agy Web Terminal

## 1. Discovery

**Problem**: Run the Antigravity CLI (`agy`) on a VPS and drive it from any browser (desktop or phone) without SSH. Each session should be a tab; sessions must keep running when the browser closes.

**Objectives**: personal remote-control tool for `agy`, easy to deploy and manage on a VPS.

**Constraints**
- Single user (owner only), accessed over the Internet via HTTPS with a simple password.
- Greenfield repo: `/Users/binhdang/works/AI/aiagent/tools/agent-duet` (empty at plan time).
- No installs without asking (user rule). tmux is **not** installed on the dev Mac yet.
- No AI attribution in commits/code.

## 2. Exploration Findings

### Reference: sibling project `agent-workspace/sandbox`
- `sandbox/Dockerfile`: `node:22-bookworm-slim`; renames `node` user (UID/GID 1000) to `agent` via `groupmod -n agent node && usermod -l agent -d /home/agent -m node`; installs agy as `USER agent` with `curl -fsSL https://antigravity.google/cli/install.sh | bash` into `/home/agent/.local/bin`; `ENV PATH=/home/agent/.local/bin:$PATH`.
- `sandbox/docker-compose.yml`: `.gemini` persisted in named volume; runs `user: "1000:1000"`.
- `sandbox/bridge/process-registry.mjs`: `cwd` validated with `fs.realpathSync` and must stay inside `WORKSPACE_ROOT` → reuse this idea for `path-guard.ts`.
- No `GEMINI_FORCE_FILE_STORAGE` used there. Headless auth was an open question in that project.

### agy CLI facts (verified locally)
- Flags: `--model <id>`, `--mode accept-edits|auto|plan`, `--dangerously-skip-permissions`, `-r/--conversation <id>`, `-c`, `--hub` (built-in web UI, not used).
- `agy login --no-browser` prints a URL and reads the auth code; `agy login --status` exits 0 if signed in.
- `agy models` output: first line `Fetching available models...`, then `<id>\t<label>` per line (e.g. `gemini-helium-medium\tGemini Helium (Medium)`).
- `agy conversations list` output:
  ```
  Saved conversations: 595 (total 658.9 MB)

  ID                                    SIZE     MODIFIED          STATUS  TITLE
  f243a74a-d54d-4edd-9f52-6c90de18fd47  37.8 MB  2026-07-23 01:04  idle    Review LuckySpin Logic Rules
  ```
  Parse rows with regex `^([0-9a-f-]{36})\s+(\S+ \S+)\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s+(\S+)\s+(.*)$`.
- Self-update: `agy update`; binary lives in `~/.local/bin` (so in the home volume).

### Library research
- Versions: @xterm/xterm 6.0, @xterm/addon-fit 0.11, @xterm/addon-web-links 0.12, node-pty 1.1, ws 8, React 19, Vite (latest), Tailwind v4 (`@tailwindcss/vite`).
- tmux: attach per WS with `tmux attach -t =<name>` (not control mode `-CC`); `set -g window-size latest`; `history-limit 50000`; `mouse on`. `monitor-activity` doesn't help for single-window sessions → poll `tmux list-windows -a -F '#{session_name} #{window_activity}'`.
- node-pty in Docker: builder needs `python3 make g++`; build as UID 1000 or `chmod +x node_modules/node-pty/prebuilds/*/spawn-helper` / `build/Release/spawn-helper` else `posix_spawnp failed`.
- Caddy v2: `{$DOMAIN} { reverse_proxy app:3000 }` handles WebSocket upgrade automatically; persist `/data`, `/config`.
- Auth: `@fastify/secure-session` (encrypted stateless cookie) + `bcryptjs` (pure JS).
- Files: `@fastify/multipart` streaming to disk; downloads via `fs.createReadStream`.

## 3. Q&A (decisions)

| # | Question | Answer | Impact |
|---|----------|--------|--------|
| 1 | What does a tab show? | Real terminal (xterm.js + PTY) running `agy` TUI | No custom chat UI; ACP not used |
| 2 | Who/where? | Only me, protected by password | Single-user auth, no multi-tenant |
| 3 | Browser close? | Session persists, reattach later | tmux-backed sessions |
| 4 | Goal | Run agent from a VPS, easy to manage | Caddy + compose deployment |
| 5 | Persistence | tmux session per tab; backend only attaches | Survives backend restart |
| 6 | Stack | Node.js + TS (node-pty + ws), React/Vite + xterm.js, one container | |
| 7 | agy auth | `agy login --no-browser` inside a web tab; creds in home volume | No special login UI |
| 8 | Workdir | Shared `/workspace` volume; pick subdir / create / git clone | Dir picker + clone in form |
| 9 | New-session form | name, dir, model, mode (default/auto/plan/skip-permissions), resume conversation | `agy` flags builder |
| 10 | agy exits | Fall back to bash in same dir | `bash -lc 'agy "$@"; exec bash'` |
| 11 | Web protection | Login page, bcrypt hash in env, HttpOnly cookie, WS checks cookie | auth plugin |
| 12 | HTTPS | Caddy in compose, Let's Encrypt | `docker/Caddyfile` |
| 13 | Toolchain | bookworm slim, user `agent` 1000, git curl tmux Node22 Python3 build-essential; extensible | Dockerfile |
| 14 | Git creds | SSH key mounted RO + GH_TOKEN + GIT_AUTHOR_NAME/EMAIL via .env | compose env/volumes |
| 15 | Mobile | Responsive + virtual key bar (Esc, Tab, Ctrl, arrows, Ctrl+C) | `MobileKeyBar` |
| 16 | agy updates | agy self-updates inside home volume | entrypoint installs only if missing |
| 17 | MVP features | rename, close=kill (confirm), detach, activity blink, file upload/download | |
| 18 | State | tmux = liveness truth, JSON metadata in volume; restart → `stopped` + restart button (`agy -r <id>` if known) | `store.ts` reconcile |
| 19 | Install agy | entrypoint installs if `~/.local/bin/agy` missing | |
| 20 | Limits | `MAX_SESSIONS` (default 10) + compose mem/cpu limits | |
| 21 | Resume UI | Dropdown from `agy conversations list` | `/api/agy/conversations` |
| 22 | Multi-device | Allowed (tmux native), no extra UI | `window-size latest` |
| 23 | Detached sessions | Sessions sidebar lists open/detached/stopped | `Sidebar` |
| 24 | Conversation ID | Diff `agy conversations list` before/after (best-effort) | `agy.ts` detector |
| 25 | Framework | Fastify + @fastify/websocket + secure-session + multipart; bcryptjs | |
| 26 | File UI | File browser panel per session dir: browse, drag-drop upload, single-file download; confined to /workspace | `FileBrowser` |
| 27 | Repo | npm workspaces `shared/ server/ web/ docker/`; local dev on macOS with real tmux; Vite proxy | |
| 28 | Tests | Vitest server (unit + real tmux w/ mock agy) + web components; manual compose smoke test | |

## 4. Architecture

**Chosen**: Pragmatic architecture + `shared/protocol.ts` (types-only shared package).

**Rationale**: flat feature modules (`tmux`, `agy`, `store`, `files`, `ws`, `activity`, `auth`) are fast to build and individually testable; push-based `/ws/events` gives instant activity/status updates; binary WS frames for PTY output avoid JSON/base64 overhead; shared types keep server/web in sync without runtime cost.

**Rejected**
- *Minimal*: 3s polling makes activity laggy; `App.tsx` would bloat.
- *Clean*: DI/interfaces per service are overkill for a single-user tool; JSON-wrapped PTY output wastes bandwidth.

### Component overview
```mermaid
flowchart LR
  B["Browser (React + xterm.js)"] -- HTTPS/WSS --> C[Caddy]
  C --> F["Fastify app :3000"]
  F -- "REST /api/*" --> S["store.ts (sessions.json)"]
  F -- "WS /ws/sessions/:id" --> P["node-pty: tmux attach -t =agyweb-id"]
  F -- "WS /ws/events" --> A["activity.ts poller"]
  P --> T[("tmux server -L agyweb")]
  T --> G["bash -lc 'agy ...; exec bash'"]
  F -- execFile --> T
  F -- execFile --> Y["agy models / conversations list"]
```

### Key conventions
- **Dedicated tmux socket**: every tmux call uses `tmux -L agyweb -f $TMUX_CONF` so the app never touches the user's own tmux server (important on the dev Mac).
- **Session IDs**: `[a-z0-9]{10}` random; tmux session name `agyweb-<id>`; always target with exact match `=agyweb-<id>`.
- **Launch command** (no shell interpolation of user data):
  `tmux new-session -d -s agyweb-<id> -c <cwd> -x 200 -y 50 -- bash -lc 'agy "$@"; exec bash' agy-web <agyArgs...>`
- **Mode → flags**: `default` → none; `auto` → `--mode auto`; `plan` → `--mode plan`; `skip-permissions` → `--dangerously-skip-permissions`. `model` → `--model <id>`. resume → `-r <uuid>`.
- **Metadata file**: `${DATA_DIR}/sessions.json` (default `/home/agent/.agy-web/sessions.json`), atomic write (tmp + rename), serialized write queue.
- **Session status**: `open` (tab visible) | `detached` (running, tab hidden) | `stopped` (tmux session gone). `stopped` is derived at reconcile time; `open`/`detached` is the user's view preference.
- **WS terminal protocol**: server→client binary frames = raw PTY bytes; client→server binary frames = keystrokes; text frames = JSON control messages (`resize`, `ping`/`pong`, `exit`, `error`).
- **Paths**: all file/dir operations go through `path-guard.ts` (`realpath` must be inside `WORKSPACE_ROOT`; reject NUL bytes; new-path checks resolve parent).
- **Env vars**: `PORT=3000`, `WORKSPACE_ROOT=/workspace`, `DATA_DIR`, `MAX_SESSIONS=10`, `AGY_BIN=agy`, `TMUX_CONF=/etc/tmux.conf`, `APP_PASSWORD_HASH`, `SESSION_SECRET` (≥32 bytes hex), `COOKIE_SECURE=true`, `DOMAIN`, `GH_TOKEN`, `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`.
