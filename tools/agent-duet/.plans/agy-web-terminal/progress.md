# Progress: agy Web Terminal

## Phases

| # | Name | Status | Started | Completed | Notes | Commit |
|---|------|--------|---------|-----------|-------|--------|
| 01 | Scaffold, shared protocol & guardrails | Completed | 2026-12-26 02:15 | 2026-12-26 02:17 | 22 tests; npm 12 blocks install scripts (node-pty) - see Phase 04 | |
| 02 | tmux & agy wrappers | Completed | 2026-12-26 02:17 | 2026-12-26 02:20 | 43 tests incl. real tmux | |
| 03 | Auth, sessions REST API & activity | Completed | 2026-12-26 02:20 | 2026-12-26 02:24 | 56 tests | |
| 04 | WebSocket PTY bridge & files API | Completed | 2026-12-26 02:24 | 2026-12-26 02:30 | 62 tests; local chmod +x spawn-helper (Docker handles in Ph07) | |
| 05 | Web shell: login, tabs, sidebar, terminal | Completed | 2026-12-26 02:30 | 2026-12-26 02:33 | 11 web + 62 server tests | |
| 06 | New-session modal & file browser UI | Completed | 2026-12-26 02:33 | 2026-12-26 02:37 | 22 web tests; added atRoot to DirListing | |
| 07 | Docker, Caddy & smoke test | Completed | 2026-12-26 02:37 | 2026-12-26 02:43 | Local docker smoke passed; VPS, domain, agy login, phone items manual | |

## Blockers
- tmux is not installed on the dev Mac (`brew install tmux`) — ask user before installing (needed from Phase 02).
- `npm install` of dependencies requires user approval (user rule: no installs without asking).

## Decision Log
| Date | Decision | Reason |
|------|----------|--------|
| 2026-12-26 | Pragmatic architecture + `shared/protocol.ts` | Speed + testability; instant activity push; shared types |
| 2026-12-26 | Dedicated tmux socket `-L agyweb` | Isolation from user's tmux server |
| 2026-12-26 | Binary WS frames for PTY data | No base64/JSON overhead |

## Quality Review

Reviewers: Simplicity (S), Correctness (C), Conventions (V). Fix groups run sequentially (fix-A..E).

### Fix A - Security hardening (C1 High, C3 High, C11 Low, C14 Low)
- C1 server secrets leaked to child processes (tmux/agy/git/pty)
- C3 TRUST_PROXY default + login rate-limit burst race
- C11 MODEL_ID_RE leading dash; C14 Caddy security headers

### Fix B - Session lifecycle & agy/tmux correctness (C2 High, C4, C5, C7, C10, S2, S4, V4 High, V13, V15)
- C2 create vs activity-poller race; C4 MAX_SESSIONS/restart TOCTOU -> lifecycle lock; S2 shared launchSession helper (+restart arg-validation guard)
- C5 detector queue holds 2-min global lock; S4/V13 module-level detection state -> per-client
- C7 orphan tmux ids not matching id regex; C10 empty models cached; V4 dev config paths relative to server/; V15 LOG_LEVEL/WEB_DIST via config

### Fix C - Server consolidation & hardening (S1 High, S3 High, S5, S10, S15, C6, C8, V8, V9, V14)
- Unified HttpError/mapPathError/error handler (outside_workspace -> 403 everywhere), isInsideRoot export, shared session-id schema, ApiError type gets retryAfter/conflicts
- Upload: atomic no-overwrite via link, resume streams on error, early conflict short-circuit; git clone stderr redaction for all URL schemes + abort on client close
- Activity redundant broadcasts, dead atRoot on /api/dirs, auth/session typing

### Fix D - Web fixes (V3 High, S6, S7, S8, S11, S12, C12, C15-web)
- TerminalPane restart hang (reconnect nonce), FileBrowser key per session, MobileKeyBar double ctrl, ctrlLatched as prop, dead reorder/wsConnected, localStorage pruning, shared path helpers + api error parsing + backoff helper, duplicate auto-naming

### Fix E - Tests, config & Docker (V1 High, V2 High, V5 High, V6 High, V7, V10, V11, V12, C9)
- typecheck covers server tests/scripts; flaky tmux/activity tests; missing tests (web Login/TerminalPane/App/api, server gaps); .gitignore; no-shared-runtime-import check script; entrypoint SSH key handling

### Deferred (documented, not fixed)
- C13 unauthenticated WS upgrade then close 4401: intentional so browser sees 4401 vs generic failure; no PTY spawned
- S9 shared WS heartbeat helper (refactor only, low value)
- C9 partial: pinning GitHub SSH host fingerprints and agy installer checksum (no official checksum published); only key-handling fixes done
- S14 dangling @agy-web symlink removal in Dockerfile (works, verified in smoke test)
- Fix A DONE: child-env allowlist, trustProxy default false + login race fix, MODEL_ID_RE, Caddy headers (68 server tests)
- Fix B DONE: lifecycle lock + reserve-before-launch, launchSession helper, per-client detector, id filter, models cache, config paths (78 server tests)
- Fix C DONE: HttpError + central error handler (outside_workspace=403), upload link-commit, git redaction/abort, activity dedupe, typed session (83 server tests)
- Fix D DONE: restart nonce, ctrlLatched prop, dead code removal, maxSessions in WS payload, shared paths/backoff/parseApiError (34 web tests)
- Fix E DONE: typecheck covers tests, helpers dedupe, flaky tests fixed, Login/App tests, .gitignore, lint script, entrypoint SSH handling (87 server + 45 web tests)

## Final
All 7 phases completed and quality-review fixes (A-E) applied on 2026-12-26 06:19. See summary.md.
