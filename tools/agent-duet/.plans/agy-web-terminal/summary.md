# Summary: agy Web Terminal

## Overview
Greenfield implementation of a single-container web UI for running the Antigravity CLI (`agy`) in persistent tmux sessions: one browser tab = one xterm.js terminal attached (via node-pty) to a tmux session. Fastify backend, React/Vite/Tailwind frontend, Caddy for HTTPS, docker compose deployment.

## Phases
| # | Name | Result |
|---|------|--------|
| 01 | Scaffold, shared protocol, guardrails | 22 tests |
| 02 | tmux & agy wrappers | real-tmux integration tests |
| 03 | Auth, sessions REST API, activity | auth + sessions API tests |
| 04 | WS PTY bridge & files API | WS + files tests |
| 05 | Web shell | login, tabs, sidebar, terminal, mobile keys |
| 06 | New-session modal & file browser | dir picker, clone, resume dropdown, upload/download |
| 07 | Docker, Caddy, smoke test | local compose smoke passed |

Final suite: **87 server tests + 45 web tests**, `typecheck` (now includes server tests/scripts), `lint` (no runtime import of `@agy-web/shared`), `build`, `docker compose config -q` all green.

## Key decisions
- Pragmatic architecture + types-only `shared/protocol.ts`; dedicated tmux socket `-L agyweb`; binary WS frames for PTY data, JSON for control.
- Launch via `bash -lc '"$AGY_BIN" "$@"; exec bash'` (no shell interpolation; falls back to bash when agy exits).
- tmux is the liveness source of truth; metadata in atomic JSON; stopped sessions restart with `agy -r <conversationId>` when detected.
- agy installed by entrypoint into the home volume (self-updates there); tmux.conf and app code live outside the volume.

## Quality review (3 reviewers, ~45 findings)
Fixed in 5 groups:
- **A security**: server secrets no longer leak to child processes; trustProxy defaults off (compose sets 1 hop behind Caddy); login limiter reserves attempts before bcrypt; model id regex; Caddy security headers.
- **B lifecycle**: create/restart/delete serialized, metadata reserved before launch (fixes poller race 500), shared `launchSession`, per-client conversation detector with short critical section, orphan id filter, no caching of empty model list, dev config paths relative to repo root.
- **C consolidation**: single `HttpError` + error handler (outside_workspace is 403 everywhere), atomic no-overwrite upload via link, git clone stderr redaction for all URL schemes and abort on client disconnect, activity broadcast dedupe.
- **D web**: restart overlay hang fixed, ctrl-latch single application, dead code removed, shared path/backoff/error-parse helpers, `maxSessions` delivered in first events message.
- **E tests/config**: typecheck covers tests, flaky tmux/activity tests made deterministic, missing Login/App/TerminalPane/API tests, `.gitignore` hardening, lint script, SSH key handling in entrypoint.

## Deferred
- Unauthenticated WS upgrade then close 4401 (intentional, no PTY spawned).
- Shared WS heartbeat helper (refactor only).
- Pinned GitHub SSH host fingerprints and agy installer checksum verification (no published checksum).
- Manual checks not run: real VPS + Let's Encrypt, real `agy login --no-browser` inside a tab, phone key bar, multi-device attach.

## Notes
- Local dev needs tmux (`brew install tmux`, installed during this work) and `chmod +x node_modules/node-pty/prebuilds/*/spawn-helper` because npm 12 blocks install scripts; Docker build handles this itself.

## Next steps
1. Manual smoke on VPS (see phase-07.md Step 6 items not marked).
2. `/dev-test .plans/agy-web-terminal` for a formal test plan.
