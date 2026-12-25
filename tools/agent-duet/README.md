# agy Web Terminal

A single-user web terminal for running the Antigravity CLI (`agy`) on a VPS and controlling it from any desktop or mobile browser. Sessions run inside persistent `tmux` sessions so agents keep running when you close your browser or switch devices.

## Overview & Architecture

```
Browser (React + xterm.js)
   │  HTTPS / WSS
   ▼
Caddy (:80 / :443, automatic TLS)
   │  HTTP / WS
   ▼
Fastify app (:3000)
   ├── REST /api/*       ──► SessionStore ($HOME/.agy-web/sessions.json)
   ├── WS /ws/sessions/:id ─► node-pty -> tmux -L agyweb attach-session
   └── WS /ws/events     ──► Activity poller (tmux list-windows)
                                    │
                                    ▼
                           tmux server (-L agyweb)
                             └── bash -lc '"${AGY_BIN:-agy}" "$@"; exec bash'
```

- **Persistent sessions**: Each tab maps to a dedicated `tmux` session (`agyweb-<id>`) on socket `agyweb`. Closing the browser or restarting the Node server does not kill your running agent unless the container itself stops.
- **Fallback to bash**: If `agy` exits (or is not yet installed/logged in), the session drops to an interactive `bash` shell in the same working directory.
- **Workspace confinement**: All directory picking, git cloning, and file upload/download operations are confined to `WORKSPACE_ROOT` (`/workspace` in Docker) via `realpath` checks.

## Local Development

Prerequisites: Node.js >= 22 and `tmux` (`brew install tmux` on macOS).

```bash
npm install
npm run dev
```

- Vite dev server runs on `http://localhost:5173` and proxies `/api` and `/ws` to Fastify on `http://localhost:3000`.
- When `NODE_ENV=development` and `APP_PASSWORD_HASH` is unset, the default login password is `dev` (logged as a warning at startup).
- Useful checks:
  - `npm test` — run server and web test suites
  - `npm run typecheck` — TypeScript check for `server` and `web`
  - `npm run build` — build `web/dist` and `server/dist`

## Deploy on a VPS

1. **Point DNS**: Create an `A` (and optional `AAAA`) record pointing your domain (e.g., `agy.example.com`) to your VPS, and ensure ports `80` and `443` are open in your firewall.

2. **Configure `.env`**:
   ```bash
   cp .env.example .env
   ```
   Generate your password hash and session secret:
   ```bash
   npm run hash-password
   openssl rand -hex 32
   ```
   Edit `.env`:
   - Set `DOMAIN=agy.example.com`.
   - Set `APP_PASSWORD_HASH` with **every `$` escaped as `$$`** (e.g. `$$2b$$12$$...`) so Docker Compose does not treat `$2b` as a variable.
   - Set `SESSION_SECRET` to the 64-character hex string from `openssl rand -hex 32`.
   - Optionally set `GH_TOKEN`, `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, and `SSH_KEY_DIR` for git operations inside sessions.

3. **Build and start**:
   ```bash
   docker compose up -d --build
   docker compose ps
   ```
   Caddy will automatically obtain and renew a Let's Encrypt TLS certificate for `DOMAIN`.

## First Run (`agy` Login)

1. Open `https://<your-domain>` and log in with your password.
2. Create a new session (e.g. Existing `/workspace`).
3. If `agy` is not signed in yet, exit to the fallback `bash` shell (or open a session after `agy` exits) and run:
   ```bash
   agy login --no-browser
   ```
   Follow the printed URL, paste the auth code back into the terminal, and verify with:
   ```bash
   agy login --status
   ```
   Credentials live in `/home/agent/.gemini` inside the persistent `agent-home` volume.

## Operations

- **View logs**:
  ```bash
  docker compose logs -f app
  docker compose logs -f caddy
  ```
- **Update the app**:
  ```bash
  git pull
  docker compose up -d --build
  ```
- **Update `agy`**: The entrypoint only installs `agy` if `~/.local/bin/agy` is missing. Inside any tab, run `agy update` to self-update in the `agent-home` volume.
- **Restarting `app`**:
  `docker compose restart app` restarts the container process, which terminates the container's `tmux` server. Sessions saved in `~/.agy-web/sessions.json` appear as **Stopped** in the sidebar; clicking **Restart** launches a new `tmux` session and passes `-r <conversationId>` automatically when a conversation ID was detected.
- **Backup persistent volumes** (`agent-home` and `workspace`):
  ```bash
  docker run --rm -v agent-home:/data -v "$PWD":/backup alpine \
    tar czf /backup/agent-home-$(date +%F).tar.gz -C /data .
  docker run --rm -v workspace:/data -v "$PWD":/backup alpine \
    tar czf /backup/workspace-$(date +%F).tar.gz -C /data .
  ```

## Security Notes

- **Full shell access**: Once authenticated, the user has full shell access inside the `app` container as `agent` (UID 1000) with access to `/workspace` and mounted credentials (`GH_TOKEN`, SSH keys).
- **Strong password**: Always use a high-entropy password when generating `APP_PASSWORD_HASH`. Login attempts are rate-limited (5 failures per 15 minutes per IP) and cookies are `HttpOnly`, `Secure`, `SameSite=Strict`, and encrypted with `SESSION_SECRET`.
- **Reverse proxy trust**: `TRUST_PROXY` defaults to `false` so `X-Forwarded-For` is ignored unless explicitly enabled. `docker-compose.yml` sets `TRUST_PROXY=1` (1 hop) because Caddy sits directly in front of the `app` container as the single reverse proxy.
- **Optional IP allowlist**: To restrict access to specific IPs, add a Caddy matcher in `docker/Caddyfile`:
  ```caddyfile
  {$DOMAIN} {
      @blocked not remote_ip 203.0.113.10/32
      respond @blocked 403
      encode zstd gzip
      reverse_proxy app:3000
      header Strict-Transport-Security "max-age=31536000"
  }
  ```

## Troubleshooting

- **`posix_spawnp failed` when opening a terminal tab**:
  This indicates `node-pty`'s `spawn-helper` lacks execute permissions or was not built for the container architecture. Ensure the image was built with `docker compose build --no-cache` and check `ls -l /app/node_modules/node-pty/build/Release/spawn-helper` inside the container.
- **Reloading `tmux.conf` changes**:
  The `tmux` server only reads `/etc/tmux.conf` when it starts. To apply config changes without recreating the container:
  ```bash
  docker compose exec app tmux -L agyweb kill-server
  ```
  (Note: this stops all running tmux sessions; use Restart in the UI to resume them.)
- **`APP_PASSWORD_HASH` fails to match in Docker Compose**:
  Docker Compose performs `$VAR` interpolation on `.env` values. Make sure every `$` in your bcrypt hash is doubled to `$$` (for example `$$2b$$12$$...`).
- **Missing `.local/bin/agy` after boot**:
  If the container booted without network access to `https://antigravity.google/cli/install.sh`, the entrypoint logs a warning and starts normally. Open a session tab (which falls back to `bash`) and run `curl -fsSL https://antigravity.google/cli/install.sh | bash`.
