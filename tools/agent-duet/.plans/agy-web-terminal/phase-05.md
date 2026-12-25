# Phase 05: Web Shell — Login, Tabs, Sidebar, Terminal

## Overview
Build the React SPA core: login gate, sessions state fed by `/ws/events`, tab bar (rename, detach, kill with confirm, activity blink), sessions sidebar (open/detached/stopped, reopen, restart), xterm.js terminal pane with reconnect/resize, and the mobile virtual key bar.

## Prerequisites
- Phase 04 completed (server API + WS available via `npm run dev -w server`).

## Files

| Action | File | Purpose |
|--------|------|---------|
| Create | `web/package.json`, `web/tsconfig.json`, `web/index.html` | React 19 + Vite + Tailwind v4 + xterm deps, viewport meta |
| Create | `web/vite.config.ts` | `@vitejs/plugin-react`, `@tailwindcss/vite`, proxy `/api` + `/ws` (`ws: true`) → `localhost:3000`, Vitest jsdom config |
| Create | `web/src/main.tsx`, `web/src/index.css` | Root render; Tailwind import, blink keyframes, full-height layout |
| Create | `web/src/api.ts` | Typed REST client (uses `@agy-web/shared` types), 401 → logout event |
| Create | `web/src/useSessions.ts` | `/ws/events` subscription + session state + actions |
| Create | `web/src/App.tsx` | Auth gate + layout (sidebar, tab bar, terminal area, panels) |
| Create | `web/src/components/Login.tsx` | Password form, error + rate-limit message |
| Create | `web/src/components/TabBar.tsx` | Tabs for `view === 'open'` sessions |
| Create | `web/src/components/Sidebar.tsx` | All sessions grouped by status, New button |
| Create | `web/src/components/TerminalPane.tsx` | xterm.js + fit + web-links, WS lifecycle, stopped overlay |
| Create | `web/src/components/MobileKeyBar.tsx` | Esc, Tab, Ctrl latch, arrows, ^C |
| Create | `web/test/*.test.tsx` | Component tests |

## Steps

### Step 1: Vite/React/Tailwind scaffold
**Goal**: `npm run dev -w web` serves the app with API/WS proxy.
**Instructions**:
1. Deps: `react`, `react-dom` ^19, `@xterm/xterm` ^6, `@xterm/addon-fit` ^0.11, `@xterm/addon-web-links` ^0.12, `@agy-web/shared`. Dev: `vite`, `@vitejs/plugin-react`, `tailwindcss` v4, `@tailwindcss/vite`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@types/react*`.
2. `index.html`: `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">` (keyboard resizes layout on mobile).
3. Dark theme by default (terminal-centric); Tailwind only, no component library.

### Step 2: API client + sessions state
**Goal**: single store of truth on the client.
**Instructions**:
- `api.ts`: `request<T>(method, url, body?)` with `credentials: 'same-origin'`, JSON, throws `ApiError`; on 401 dispatch `window` event `auth:required`. Methods for every endpoint in Phase 03/04.
- `useSessions()`:
  - opens `/ws/events` (`wss` when https), reconnects with backoff 0.5→10 s;
  - state: `sessions: Session[]`, `activity: Record<id, number>`, `lastSeen: Record<id, number>` (persisted in `localStorage`), `activeId` (persisted in `localStorage`);
  - handles `sessions` (replace list) and `activity` (update map) messages;
  - actions: `create`, `rename`, `setView(id, 'open'|'detached')`, `kill`, `restart`, `reorder`, `select(id)` (marks `lastSeen[id] = now`);
  - derived `unread(id) = activity[id] > lastSeen[id] && id !== activeId`.
- When the active tab is visible, update `lastSeen` on each activity event for it.

### Step 3: Login + App layout
**Goal**: gate and responsive shell.
**Instructions**:
- On load call `GET /api/auth/me`; show `Login` if 401. `Login` posts password; shows "Too many attempts, retry in N min" on 429.
- Layout (desktop ≥ md): left `Sidebar` (collapsible, 240 px), top `TabBar`, main terminal area, optional right `FileBrowser` panel (Phase 06 placeholder button). Mobile: sidebar as slide-over drawer (hamburger), tab bar horizontally scrollable, `MobileKeyBar` fixed above the on-screen keyboard.
- **Keep every open tab's `TerminalPane` mounted** (hide inactive with `hidden`/`display:none`) so WS + scrollback persist while switching tabs; call `fit()` when a pane becomes visible.
- Header actions: New session (opens modal from Phase 06; temporary minimal prompt acceptable until then), Logout.

### Step 4: TabBar + Sidebar
**Goal**: session management UX.
**Instructions**:
- `TabBar`: tabs for sessions with `view === 'open'` (including `stopped` ones, shown with a grey dot) in `order`. Each tab: name, unread dot (pulsing via CSS `animate-pulse` / custom blink keyframes), double-click to rename inline (Enter save, Esc cancel, 1..60 chars), menu/buttons: Detach (eye-off icon), Close (×) → `confirm('Kill session "<name>"? The agent process will be terminated.')` → `kill`. Middle-click = detach.
- `Sidebar`: sections **Open**, **Detached**, **Stopped**; item click → `setView(id,'open')` + `select(id)`; stopped items show Restart button; show cwd (relative) and model as secondary text; New Session button on top; count `live/MAX` badge (MAX from `GET /api/sessions` response header `X-Max-Sessions` or a small `/api/config` — choose header to avoid new endpoint).
- Drag-to-reorder is out of scope (order = creation order); keep `reorder` action unused.

### Step 5: TerminalPane
**Goal**: robust terminal per session.
**Instructions**:
- Create `Terminal({ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 14 (13 on mobile), scrollback: 5000, cursorBlink: true, allowProposedApi: false, theme })`, load `FitAddon`, `WebLinksAddon`; `term.open(div)`; `fit()`.
- WS URL: `/ws/sessions/<id>?cols=<c>&rows=<r>`; `binaryType = 'arraybuffer'`.
  - `onmessage`: ArrayBuffer → `term.write(new Uint8Array(buf))`; string → JSON control (`exit` → mark ended; `error` → show toast).
  - `term.onData(d)` → `ws.send(new TextEncoder().encode(d))` (binary).
  - `term.onBinary` likewise.
  - Resize: `ResizeObserver` on container, debounce 100 ms → `fit()` → if changed send `{type:'resize',cols,rows}`; also send right after open.
  - Reconnect: on close with code ≠ 1000/4401/4404 → exponential backoff 0.5→10 s, show subtle "reconnecting…" badge; on reconnect call `term.reset()` before tmux repaints to avoid duplicated screen garbage.
  - 4404 / `status === 'stopped'` → overlay "Session stopped" with **Restart** button (calls `restart`, then reconnects when status becomes open).
  - 4401 → dispatch `auth:required`.
  - Ping every 25 s.
- Expose imperative `sendInput(str)` via `ref` for `MobileKeyBar`.
- Focus terminal on tab select. Dispose terminal + WS on unmount.

### Step 6: MobileKeyBar
**Goal**: usable on phones.
**Instructions**:
- Visible when `matchMedia('(pointer: coarse)')` or width < 768 px (toggle button to hide).
- Keys: `Esc` (`\x1b`), `Tab` (`\t`), `Ctrl` (latching toggle; next character typed in terminal or next key-bar key is converted: `a..z` → `charCode - 96`), `↑ ↓ ← →` (`\x1b[A`, `\x1b[B`, `\x1b[D`, `\x1b[C`), `^C` (`\x03`), optionally `/` and `Enter`.
- Ctrl latch integration: wrap `term.onData` — if latch active and data is a single letter, send control code and release latch.
- Buttons use `onPointerDown` + `preventDefault` to keep focus/keyboard open.

## Testing
- `TabBar.test.tsx`: renders open tabs only; unread dot shows when activity > lastSeen; rename inline commits on Enter; close asks confirm and calls kill only when confirmed; detach calls setView.
- `Sidebar.test.tsx`: groups by status; restart button only for stopped; click detached reopens.
- `MobileKeyBar.test.tsx`: each key emits expected sequence; Ctrl latch converts next letter and releases.
- `useSessions.test.ts`: reducer-style tests for `sessions`/`activity` messages and `unread` derivation (mock WebSocket).
- Manual: `npm run dev` with real tmux + real `agy` on macOS → create session (temporary prompt), type into agy, switch tabs, refresh browser (tabs + scrollback return), detach/reopen, kill.

## Checklist
- [x] Step 1 scaffold
- [x] Step 2 api + useSessions
- [x] Step 3 login + layout
- [x] Step 4 TabBar + Sidebar
- [x] Step 5 TerminalPane
- [x] Step 6 MobileKeyBar
- [x] Tests pass
- [x] Code reviewed

## Implementation Progress
- Added `X-Max-Sessions` response header to `GET /api/sessions` in `server/src/sessions.ts` with assertion in `server/test/sessions.test.ts`.
- Replaced stub `web/src/main.ts` with `web/src/main.tsx` and configured React 19, Vite, Tailwind v4, xterm.js, and Vitest jsdom in `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, and `web/src/index.css`.
- Implemented `web/src/api.ts`, `web/src/useSessions.ts`, `web/src/App.tsx`, `web/src/components/{Login,TabBar,Sidebar,TerminalPane,MobileKeyBar}.tsx`, and component/hook unit tests in `web/test/`.
- Verified `npm test -w web` (4 files, 11 tests), `npm test -w server` (10 files, 62 tests), `npm run typecheck`, `npm run build`, and smoke checks for `/api/health`, `/api/sessions` (`X-Max-Sessions`), and built SPA serving at `/`.
