# Phase 06: New-Session Modal & File Browser UI

## Overview
Complete the UX: the New Session modal (name, directory picker / create / git clone, model, mode, resume-conversation dropdown) and the per-session File Browser panel (browse, drag-drop upload, single-file download).

## Prerequisites
- Phase 05 completed.

## Files

| Action | File | Purpose |
|--------|------|---------|
| Create | `web/src/components/NewSessionModal.tsx` | Create-session form |
| Create | `web/src/components/DirPicker.tsx` | Navigable directory list backed by `GET /api/dirs` |
| Create | `web/src/components/FileBrowser.tsx` | Right-side/slide-over file panel for active session |
| Modify | `web/src/App.tsx` | Wire modal + file panel toggles |
| Modify | `web/src/api.ts` | `upload()` with progress via `XMLHttpRequest` |
| Create | `web/test/NewSessionModal.test.tsx`, `web/test/FileBrowser.test.tsx` | Component tests |

## Steps

### Step 1: DirPicker
**Goal**: choose a directory under `/workspace`.
**Instructions**:
- Props: `value: string` (relative path), `onChange`. Shows breadcrumb (`workspace / a / b`), list of subdirectories from `GET /api/dirs?path=`, click to enter, "Use this folder" selects current. Loading + error states.

### Step 2: NewSessionModal
**Goal**: produce a valid `CreateSessionRequest`.
**Instructions**:
- Fields:
  - **Name** (required, default derived from folder basename, 1..60).
  - **Directory** — segmented control `Existing | New folder | Git clone`:
    - Existing → `DirPicker`.
    - New folder → parent `DirPicker` + folder name input (validate `^[A-Za-z0-9._-]+$`, not `.`/`..`).
    - Git clone → URL input (validate `https://`, `ssh://`, `git@`) + parent `DirPicker` + target folder name (auto-filled from repo name, `.git` stripped).
  - **Model** — `<select>` from `GET /api/agy/models` (`label` shown, `id` sent) with first option "Default (agy setting)"; if the list is empty/error → free-text input with hint.
  - **Mode** — radio: Default / Auto / Plan / Skip permissions (the last shows a red warning "agent runs any command without asking").
  - **Resume conversation** — `<select>` from `GET /api/agy/conversations`: first option "New conversation"; options `title — modified (status)`; client-side filter input when > 20 items; refresh button. When a conversation is chosen, name defaults to its title if name untouched.
- Submit → `create(req)`; disable while pending (clone can take long: show "Cloning…" spinner); on success close modal, `select(newId)`; on error show server `message` inline (e.g. `max_sessions`, `exists`, git stderr).
- Remember last used model/mode in `localStorage`.
- Mobile: modal becomes full-screen sheet.

### Step 3: FileBrowser
**Goal**: manage files of the active session's directory.
**Instructions**:
- Toggle via header button / `Ctrl+Shift+E`; desktop: resizable right panel (280–600 px); mobile: full-screen sheet.
- Starts at session cwd (`path='.'`); breadcrumb with `..` navigation (server stops at workspace root → disable `..` when response path is root).
- List: dirs first; icon, name, size (human), mtime (relative); click dir → enter; click file → download (`window.location = /api/sessions/:id/files/download?path=`), or explicit download button.
- Upload: "Upload" button (`<input type=file multiple>`) and drag-and-drop onto the panel (highlight drop zone). Use `XMLHttpRequest` to show per-batch progress; on 409 ask "Overwrite N existing files?" → retry with `?overwrite=1`; on 413 show limit message. Refresh listing after upload.
- Refresh button; empty-state text.

### Step 4: Wire into App
**Goal**: integrate.
**Instructions**: replace the Phase 05 temporary "new session" prompt with `NewSessionModal`; add file panel toggle bound to `activeId` (panel closes/clears when no active session or session stopped).

## Testing
- `NewSessionModal.test.tsx` (mock `api`): models/conversations populate selects; empty models → free-text input; clone mode builds request `{dirMode:'clone', gitUrl, path:'parent/repo'}`; invalid folder name blocks submit; choosing conversation sets `conversationId` and default name; server error displayed.
- `FileBrowser.test.tsx`: renders listing (dirs first); entering a dir requests new path; upload calls api with files; 409 triggers overwrite confirm then retries with overwrite flag; download link URL correct.
- Manual on macOS dev: create via each dir mode (clone a public repo), resume an existing conversation, upload/download a file, check path cannot go above workspace.

## Checklist
- [x] Step 1 DirPicker
- [x] Step 2 NewSessionModal
- [x] Step 3 FileBrowser
- [x] Step 4 wiring
- [x] Tests pass
- [x] Code reviewed

## Implementation Progress

- **Step 1 (`web/src/components/DirPicker.tsx`)**: Implemented workspace-relative directory picker backed by `GET /api/dirs` with clickable breadcrumbs (`workspace / ...`), hidden folder toggle, loading/error/retry states, and "Use this folder" selection.
- **Step 2 (`web/src/components/NewSessionModal.tsx`)**: Implemented full New Session modal/sheet with auto-derived session name, segmented `Existing | New folder | Git clone` directory modes with client-side folder/URL validation and repo name extraction, model select with empty/error free-text fallback, mode radio with `skip-permissions` warning, conversation resume select with refresh and >20 client filter, `localStorage` persistence for last model/mode, and inline server errors.
- **Step 3 (`web/src/components/FileBrowser.tsx`, `web/src/api.ts`)**: Upgraded `api.uploadFiles` to `XMLHttpRequest` with progress reporting and structured `409` `conflicts` metadata; added optional `atRoot?: boolean` to `DirListing` in `shared/src/protocol.ts`, `server/src/files.ts`, and `server/src/dirs.ts` so `..` disables reliably at workspace root. Implemented resizable desktop / full-screen mobile FileBrowser with breadcrumb + `..` navigation, dirs-first sorting, download links, button + drag-and-drop multi-file upload with progress bar, `409` overwrite confirm retry, and `413` limit feedback.
- **Step 4 (`web/src/App.tsx`)**: Wired `NewSessionModal`, `FileBrowser`, active running-session guard (auto-closes when no active running session), and `Ctrl+Shift+E` toggle shortcut.
- **Verification**: Added `web/test/NewSessionModal.test.tsx`, `web/test/FileBrowser.test.tsx`, and `atRoot` coverage in `server/test/files.test.ts`. Verified `npm test -w web` (6 files, 22 tests), `npm test -w server` (10 files, 62 tests), `npm run typecheck`, and `npm run build` all pass.
