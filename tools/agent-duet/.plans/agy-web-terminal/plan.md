# agy Web Terminal

## Overview
A single Docker container on a VPS runs the Antigravity CLI (`agy`) inside persistent tmux sessions, plus a web UI where each browser tab is a real terminal (xterm.js) attached to one session. Fastify (TypeScript) serves the React SPA, REST API, and WebSockets that bridge `node-pty` ⇄ `tmux attach`; Caddy fronts it with automatic HTTPS.

## Objectives
- [x] Create / rename / detach / kill / restart `agy` sessions from the web, one tab per session
- [x] Sessions survive browser disconnects, backend restarts (tmux), and recover after container restarts (`stopped` → restart with `agy -r <conversationId>`)
- [x] New-session form: name, directory (existing / new / git clone), model, mode, resume-conversation dropdown
- [x] Activity indicator, per-session file browser (upload/download), mobile virtual key bar
- [x] Password-protected, HTTPS via Caddy, deployable with `docker compose up -d`

## Tech Stack
- Server: Node 22, TypeScript, Fastify 5 (+ websocket, secure-session, multipart, static), node-pty 1.1, bcryptjs, Vitest
- Web: React 19, Vite, Tailwind v4, @xterm/xterm 6 (+ addon-fit, addon-web-links), Vitest + Testing Library
- Shared: `shared/` types-only package (`protocol.ts`)
- Infra: Debian bookworm slim (`node:22-bookworm-slim`), tmux, Caddy v2, docker compose

## Phases

| # | Name | Files | Depends | Est |
|---|------|-------|---------|-----|
| 01 | Scaffold, shared protocol & guardrails | 10 files | - | S |
| 02 | tmux & agy wrappers | 7 files | 01 | M |
| 03 | Auth, sessions REST API & activity | 8 files | 02 | M |
| 04 | WebSocket PTY bridge & files API | 6 files | 03 | M |
| 05 | Web shell: login, tabs, sidebar, terminal | 10 files | 04 | L |
| 06 | New-session modal & file browser UI | 6 files | 05 | M |
| 07 | Docker, Caddy & smoke test | 7 files | 06 | M |

> Details: `phase-XX.md` | Decisions: `context.md`

## Success Criteria
- [x] `npm test` green in `server/` and `web/` (unit + real-tmux integration with mock `agy`)
- [x] Local dev loop on macOS (`npm run dev`) creates a session and shows a working terminal
- [x] `docker compose up -d --build` on a VPS serves HTTPS on `$DOMAIN`, login works, `agy login --no-browser` works inside a tab and persists across container restarts
- [x] Closing the browser and reopening shows the same tabs with full scrollback
- [x] `docker compose restart app` → tabs show `stopped` → Restart resumes the conversation (when its ID was detected)
- [x] Upload/download confined to `/workspace` (traversal + symlink escape tests pass)

## Risks
| Risk | Impact | Mitigation |
|------|--------|------------|
| Full shell exposed on the Internet | H | bcrypt password, HttpOnly+Secure+SameSite cookie, login rate limit, WS cookie + Origin check, HTTPS only via Caddy |
| `agy` CLI output format changes (`models`, `conversations list`) | M | Tolerant parsers with header validation; UI falls back to free-text model / no resume; ID detection is best-effort |
| Conversation ID diff ambiguous (parallel starts) | M | Only bind when exactly one new ID appears; serialize detection; fallback to fresh `agy` on restart |
| node-pty native build / `spawn-helper` EACCES as UID 1000 | M | Multi-stage build as UID 1000, `chmod +x spawn-helper`, verify in smoke test |
| `/home/agent` volume shadows image content | M | `tmux.conf` in `/etc`, app in `/app`, `agy` installed by entrypoint when missing |
| tmux not installed on dev Mac | L | Prerequisite: `brew install tmux` (ask user before installing) |

## References
- `context.md` - Architecture decisions, Q&A, exploration findings
- `phase-01.md` to `phase-07.md` - Detailed implementation steps
- `progress.md` - Current status and blockers
