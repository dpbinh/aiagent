# Phase 04: Frontend State & Shared StatusDot UI

## Overview
Update frontend session state to handle `status` WebSocket events and `done`/`error` dismissal on view, extract a shared `<StatusDot />` component, and wire it into both `TabBar` and `DetachedMenu`.

## Prerequisites
- Phase 01 and Phase 03 completed.

## Files

| Action | File | Purpose |
|--------|------|---------|
| Modify | `web/src/useSessions.ts` | Store `workState` / `workStateAt`, handle `status` WS event, expose `workState(id)` selector |
| Create | `web/src/components/StatusDot.tsx` | Shared status indicator component with `unread` fallback |
| Modify | `web/src/index.css` | Add subtle pulse animation for `working` state (keep `.animate-unread` for `waiting`/fallback) |
| Modify | `web/src/components/TabBar.tsx` | Replace inline status dot with `<StatusDot />` |
| Modify | `web/src/components/DetachedMenu.tsx` | Replace inline `StatusDot` with shared `<StatusDot />` and update badge highlight logic |
| Modify | `web/src/App.tsx` | Pass `workState` selector from `useSessions()` to `TabBar` and `DetachedMenu` |
| Create | `web/test/StatusDot.test.tsx` | Unit tests for all visual states and `unread` fallback |
| Modify | `web/test/useSessions.test.ts` | Reducer & WS tests for `status` events, `done`/`error` clearing, and `waiting` persistence |
| Modify | `web/test/TabBar.test.tsx` | Verify `waiting`, `done`, `error`, `working`, and fallback `unread` rendering |

## Steps

### Step 1: Extend `web/src/useSessions.ts`
**Goal**: Track server-reported `workState` / `workStateAt` and derive effective display state according to user UX rules.
**Instructions**:
1. Import `type { WorkState }` from `@agy-web/shared`.
2. Add to `SessionsState`:
   ```ts
   workStates: Record<string, { state: WorkState; at: number }>;
   ```
3. Add action to `SessionsAction`:
   ```ts
   | { type: 'status'; sessionId: string; workState: WorkState; at: number; isVisible: boolean; now: number }
   ```
4. Update `sessionsReducer`:
   - `set_sessions`: rebuild `workStates` from `action.sessions` (`s.workState !== undefined` → `{ state: s.workState, at: s.workStateAt ?? 0 }`, keeping newer local entry if `prev.at > incoming.at`). When marking `nextActiveId` seen (`isVisible`), update `lastSeen[nextActiveId] = Math.max(prev, nextActivity, nextWorkStateAt, action.now)` so an already-active tab doesn't stay stuck on `done`/`error`.
   - `status`: update `workStates[action.sessionId]` if `action.at >= prev.at`. If `action.sessionId === state.activeId && action.isVisible && (action.workState === 'done' || action.workState === 'error')`, advance `lastSeen[action.sessionId] = Math.max(prev, action.at, action.now)` so `done`/`error` does not flash on a tab the user is actively looking at.
   - `select` / `mark_active_seen`: advance `lastSeen[id]` to `Math.max(prev, activity[id] ?? 0, workStates[id]?.at ?? 0, action.now)` — this automatically clears `done`/`error` to `idle` on click/focus and persists across page refresh via `localStorage`!
   - `remove_session`: delete `workStates[action.id]`.
5. Export pure selector `getEffectiveWorkState(sessionId, workStates, lastSeen)`:
   - If `workStates[sessionId]` is `undefined`: return `undefined` (triggers `unread` fallback).
   - If `state === 'waiting'`: always return `'waiting'` (ignores `lastSeen` and `activeId`).
   - If `state === 'done' || state === 'error'`: if `(lastSeen[sessionId] ?? 0) >= at`, return `'idle'`; else return `state`.
   - Otherwise (`'working'` or `'idle'`): return `state`.
6. Handle `msg.type === 'status'` in `/ws/events` `ws.onmessage` handler.
7. Expose `workState: (id: string) => WorkState | undefined` from `useSessions()`.

### Step 2: Create Shared `<StatusDot />` & Styles
**Goal**: Render clear, accessible, consistent status dots across `TabBar` and `DetachedMenu`.
**Instructions**:
1. In `web/src/index.css`, add `@keyframes working-pulse` and `.animate-working` (gentle opacity pulse, distinct from the sharper `.animate-unread` blink used for `waiting`).
2. Create `web/src/components/StatusDot.tsx` accepting `{ stopped: boolean; workState?: WorkState; unread: boolean; size?: 'sm' | 'md' }`:
   - `stopped`: `bg-zinc-500`, `aria-label="Stopped"`, `title="Session stopped"`, `data-status="stopped"`
   - `workState === 'waiting'`: `bg-amber-400 animate-unread`, `aria-label="Waiting for input"`, `title="Waiting for your decision"`, `data-status="waiting"`
   - `workState === 'error'`: `bg-rose-500`, `aria-label="Error"`, `title="Ended with error"`, `data-status="error"`
   - `workState === 'done'`: `bg-sky-400`, `aria-label="Done"`, `title="Task finished"`, `data-status="done"`
   - `workState === 'working'`: `bg-emerald-400 animate-working`, `aria-label="Working"`, `title="Agent working"`, `data-status="working"`
   - `workState === 'idle'`: `bg-emerald-500`, `aria-label="Ready"`, `title="Ready"`, `data-status="idle"`
   - `workState === undefined && unread` (fallback for non-`agy` shells): `bg-amber-400 animate-unread`, `data-unread="true"`, `aria-label="Unread activity"`, `title="Unread activity"`
   - `workState === undefined && !unread`: `bg-emerald-500`, `aria-label="Running"`, `title="Running"`

### Step 3: Wire into `TabBar.tsx`, `DetachedMenu.tsx`, and `App.tsx`
**Goal**: Use `<StatusDot />` everywhere sessions are listed.
**Instructions**:
1. Add `workState?: (id: string) => WorkState | undefined` prop to `TabBarProps` and `DetachedMenuProps`.
2. In `TabBar.tsx`, replace the inline status dot ternary with `<StatusDot stopped={isStopped} workState={workState?.(session.id)} unread={hasUnread} />`.
3. In `DetachedMenu.tsx`:
   - Remove the local `StatusDot` function and import the shared `<StatusDot />`.
   - Update the summary badge on the "Detached (N)" button:
     - Blinking amber if any detached session is `waiting` (or fallback `unread`).
     - Solid sky blue if any detached session is `done` (or rose for `error`) when none are `waiting`.
4. In `App.tsx`, pass `workState={sessionsState.workState}` to `<TabBar />` and `<DetachedMenu />`.

### Step 4: Write Frontend Tests
**Goal**: Verify all reducer rules, WS event handling, and UI rendering.
**Instructions**:
1. Create `web/test/StatusDot.test.tsx` testing all 8 visual branches (`stopped`, `waiting`, `error`, `done`, `working`, `idle`, fallback `unread`, fallback `running`).
2. Update `web/test/useSessions.test.ts`:
   - Test `status` WS frame updates `workState(id)`.
   - Test `done` and `error` clear to `idle` upon `select(id)` and stay cleared after a subsequent `set_sessions` snapshot with the same `workStateAt`.
   - Test `waiting` remains `'waiting'` even on the active tab after `select(id)` and `mark_active_seen`, and only clears when a newer `status` event (`working` / `idle`) arrives.
   - Test `workState(id)` returns `undefined` when no hook state exists (preserving `unread` fallback).
3. Update `web/test/TabBar.test.tsx` to verify `<StatusDot />` renders `Waiting for input`, `Done`, `Error`, `Working`, and preserves existing `Unread activity` fallback tests.

## Testing
- Run `npm test --workspace=web`
- Run `npm test` (full workspace: server + web)
- Run `npm run typecheck` and `npm run build`

## Checklist
- [x] `useSessions.ts` handles `status` events and `done`/`error` dismissal
- [x] `StatusDot.tsx` created and styled in `index.css`
- [x] `TabBar.tsx`, `DetachedMenu.tsx`, `App.tsx` updated
- [x] All web, server, typecheck, and build checks pass

## Implementation Progress
- **2026-12-26**: Step 1 — Extended `web/src/useSessions.ts` with `workStates` state, `status` action/WS frame handling, `getEffectiveWorkState()` pure selector, `done`/`error` dismissal on view/select, and `workState(id)` hook helper.
- **2026-12-26**: Step 2 — Added `@keyframes working-pulse` / `.animate-working` to `web/src/index.css` and created shared `web/src/components/StatusDot.tsx` covering `stopped`, `waiting`, `error`, `done`, `working`, `idle`, and fallback `unread`/`running` states.
- **2026-12-26**: Step 3 — Wired `workState` and `<StatusDot />` into `web/src/components/TabBar.tsx`, `web/src/components/DetachedMenu.tsx` (removing local `StatusDot` and updating summary badge priority: `waiting`/fallback `unread` → `error` → `done`), and `web/src/App.tsx`.
- **2026-12-26**: Step 4 — Created `web/test/StatusDot.test.tsx` (8 tests) and updated `web/test/useSessions.test.ts` and `web/test/TabBar.test.tsx`.
- **Files created**:
  - `web/src/components/StatusDot.tsx`
  - `web/test/StatusDot.test.tsx`
- **Files modified**:
  - `web/src/useSessions.ts`
  - `web/src/index.css`
  - `web/src/components/TabBar.tsx`
  - `web/src/components/DetachedMenu.tsx`
  - `web/src/App.tsx`
  - `web/test/useSessions.test.ts`
  - `web/test/TabBar.test.tsx`
- **Decisions**:
  - Kept `prevWork` on `set_sessions` when an incoming session omits `workState`, matching `activity` cache preservation semantics while still pruning removed session IDs.
  - In `DetachedMenu` summary badge, prioritized `waiting`/fallback `unread` (blinking amber) over `error` (rose) over `done` (sky blue).
- **Verified**: `npm test --workspace=web` (13 files, 73 tests), `npm test` (lint + server 15 files / 116 tests + web 13 files / 73 tests), `npm run typecheck`, `npm run build` — all exited 0.
