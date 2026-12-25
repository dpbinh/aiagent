import type {
  AgyConversation,
  AgyModel,
  CreateSessionRequest,
  DirMode,
  SessionMode,
} from '@agy-web/shared';
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ApiRequestError, api } from '../api';
import { basenameRelPath, joinRelPath } from '../paths';
import { DirPicker } from './DirPicker';

const LAST_MODEL_STORAGE_KEY = 'agy-web:lastModel';
const LAST_MODE_STORAGE_KEY = 'agy-web:lastMode';
const FOLDER_NAME_RE = /^[A-Za-z0-9._-]+$/;
const GIT_URL_RE = /^(https:\/\/|ssh:\/\/|git@)[^\s]+$/;

const MODE_OPTIONS: Array<{ value: SessionMode; label: string }> = [
  { value: 'default', label: 'Default' },
  { value: 'auto', label: 'Auto' },
  { value: 'plan', label: 'Plan' },
  { value: 'skip-permissions', label: 'Skip permissions' },
];

const DIR_MODE_OPTIONS: Array<{ value: DirMode; label: string }> = [
  { value: 'existing', label: 'Existing' },
  { value: 'new', label: 'New folder' },
  { value: 'clone', label: 'Git clone' },
];

function readStoredModel(): string {
  try {
    return window.localStorage.getItem(LAST_MODEL_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function readStoredMode(): SessionMode {
  try {
    const raw = window.localStorage.getItem(LAST_MODE_STORAGE_KEY);
    if (raw === 'default' || raw === 'auto' || raw === 'plan' || raw === 'skip-permissions') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'default';
}

function saveLastPreferences(model: string, mode: SessionMode): void {
  try {
    if (model.trim()) {
      window.localStorage.setItem(LAST_MODEL_STORAGE_KEY, model.trim());
    } else {
      window.localStorage.removeItem(LAST_MODEL_STORAGE_KEY);
    }
    window.localStorage.setItem(LAST_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function isValidFolderName(name: string): boolean {
  const trimmed = name.trim();
  return (
    trimmed.length > 0 &&
    trimmed !== '.' &&
    trimmed !== '..' &&
    FOLDER_NAME_RE.test(trimmed)
  );
}

export function isValidGitUrl(url: string): boolean {
  const trimmed = url.trim();
  return trimmed.length > 0 && GIT_URL_RE.test(trimmed) && !trimmed.includes('\0');
}

export function extractRepoName(gitUrl: string): string {
  const trimmed = gitUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  const lastSlash = trimmed.lastIndexOf('/');
  const lastColon = trimmed.lastIndexOf(':');
  const sepIdx = Math.max(lastSlash, lastColon);
  let base = sepIdx >= 0 ? trimmed.slice(sepIdx + 1) : trimmed;
  if (base.endsWith('.git')) {
    base = base.slice(0, -4);
  }
  const sanitized = base.replace(/[^A-Za-z0-9._-]/g, '-');
  if (!sanitized || sanitized === '.' || sanitized === '..') return '';
  return sanitized;
}

export interface NewSessionModalProps {
  onClose: () => void;
  onCreate: (req: CreateSessionRequest) => Promise<unknown>;
}

export function NewSessionModal({ onClose, onCreate }: NewSessionModalProps) {
  const [name, setName] = useState('workspace');
  const [nameTouched, setNameTouched] = useState(false);

  const [dirMode, setDirMode] = useState<DirMode>('existing');
  const [existingDir, setExistingDir] = useState('');
  const [newParentDir, setNewParentDir] = useState('');
  const [newFolder, setNewFolder] = useState('');
  const [cloneParentDir, setCloneParentDir] = useState('');
  const [gitUrl, setGitUrl] = useState('');
  const [cloneFolder, setCloneFolder] = useState('');
  const [cloneFolderTouched, setCloneFolderTouched] = useState(false);

  const [model, setModel] = useState<string>(readStoredModel);
  const [models, setModels] = useState<AgyModel[]>([]);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [modelsUnavailable, setModelsUnavailable] = useState(false);

  const [mode, setMode] = useState<SessionMode>(readStoredMode);

  const [conversationId, setConversationId] = useState('');
  const [conversations, setConversations] = useState<AgyConversation[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(true);
  const [conversationsError, setConversationsError] = useState<string | null>(null);
  const [conversationFilter, setConversationFilter] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadConversations = useCallback(async () => {
    setConversationsLoading(true);
    setConversationsError(null);
    try {
      const res = await api.listConversations();
      setConversations(res.conversations);
      if (res.error) {
        setConversationsError(res.error);
      }
    } catch (err) {
      setConversations([]);
      setConversationsError(
        err instanceof ApiRequestError ? err.message : 'Failed to load conversations',
      );
    } finally {
      setConversationsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .listModels()
      .then((res) => {
        if (!active) return;
        setModels(res.models);
        const unavailable = Boolean(res.error) || res.models.length === 0;
        setModelsUnavailable(unavailable);
        if (!unavailable) {
          setModel((prev) =>
            prev && !res.models.some((m) => m.id === prev) ? '' : prev,
          );
        }
      })
      .catch(() => {
        if (!active) return;
        setModels([]);
        setModelsUnavailable(true);
      })
      .finally(() => {
        if (active) setModelsLoaded(true);
      });

    void loadConversations();

    return () => {
      active = false;
    };
  }, [loadConversations]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  // Keep auto-derived name synced while untouched
  useEffect(() => {
    if (nameTouched) return;
    if (conversationId) {
      const selected = conversations.find((c) => c.id === conversationId);
      if (selected?.title.trim()) {
        setName(selected.title.trim().slice(0, 60));
        return;
      }
    }
    if (dirMode === 'existing') {
      setName(basenameRelPath(existingDir).slice(0, 60));
    } else if (dirMode === 'new') {
      setName((newFolder.trim() || basenameRelPath(newParentDir)).slice(0, 60));
    } else {
      setName((cloneFolder.trim() || basenameRelPath(cloneParentDir)).slice(0, 60));
    }
  }, [
    nameTouched,
    conversationId,
    conversations,
    dirMode,
    existingDir,
    newFolder,
    newParentDir,
    cloneFolder,
    cloneParentDir,
  ]);

  const filteredConversations = useMemo(() => {
    const q = conversationFilter.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.id === conversationId ||
        c.title.toLowerCase().includes(q) ||
        c.modified.toLowerCase().includes(q) ||
        c.status.toLowerCase().includes(q),
    );
  }, [conversations, conversationFilter, conversationId]);

  const folderError = useMemo(() => {
    if (dirMode === 'new') {
      if (!newFolder.trim()) return null;
      if (!isValidFolderName(newFolder)) {
        return 'Use letters, numbers, ".", "_", or "-" (not "." or "..").';
      }
    }
    if (dirMode === 'clone') {
      if (!cloneFolder.trim()) return null;
      if (!isValidFolderName(cloneFolder)) {
        return 'Use letters, numbers, ".", "_", or "-" (not "." or "..").';
      }
    }
    return null;
  }, [dirMode, newFolder, cloneFolder]);

  const gitUrlError = useMemo(() => {
    if (dirMode !== 'clone' || !gitUrl.trim()) return null;
    if (!isValidGitUrl(gitUrl)) {
      return 'URL must start with https://, ssh://, or git@ and contain no spaces.';
    }
    return null;
  }, [dirMode, gitUrl]);

  const canSubmit = useMemo(() => {
    if (submitting) return false;
    const trimmedName = name.trim();
    if (trimmedName.length < 1 || trimmedName.length > 60) return false;
    if (dirMode === 'new' && !isValidFolderName(newFolder)) return false;
    if (dirMode === 'clone') {
      if (!isValidGitUrl(gitUrl)) return false;
      if (!isValidFolderName(cloneFolder)) return false;
    }
    return true;
  }, [submitting, name, dirMode, newFolder, gitUrl, cloneFolder]);

  function handleGitUrlChange(nextUrl: string) {
    setGitUrl(nextUrl);
    if (!cloneFolderTouched) {
      setCloneFolder(extractRepoName(nextUrl));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const trimmedName = name.trim();
    if (trimmedName.length < 1 || trimmedName.length > 60) {
      setError('Session name must be 1..60 characters.');
      return;
    }

    let targetPath: string;
    if (dirMode === 'existing') {
      targetPath = existingDir || '.';
    } else if (dirMode === 'new') {
      if (!isValidFolderName(newFolder)) {
        setError('Please enter a valid folder name (letters, numbers, ".", "_", "-").');
        return;
      }
      targetPath = joinRelPath(newParentDir, newFolder);
    } else {
      if (!isValidGitUrl(gitUrl)) {
        setError('Git URL must start with https://, ssh://, or git@ and contain no spaces.');
        return;
      }
      if (!isValidFolderName(cloneFolder)) {
        setError('Please enter a valid target folder name.');
        return;
      }
      targetPath = joinRelPath(cloneParentDir, cloneFolder);
    }

    const req: CreateSessionRequest = {
      name: trimmedName,
      dirMode,
      path: targetPath,
      ...(dirMode === 'clone' ? { gitUrl: gitUrl.trim() } : {}),
      ...(model.trim() ? { model: model.trim() } : {}),
      mode,
      ...(conversationId ? { conversationId } : {}),
    };

    setSubmitting(true);
    setError(null);
    try {
      await onCreate(req);
      saveLastPreferences(model, mode);
      onClose();
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setError(err.message);
      } else if (err instanceof Error && err.message) {
        setError(err.message);
      } else {
        setError('Failed to create session');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="New session"
      className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-black/75 sm:p-4"
    >
      <div className="flex h-full w-full flex-col bg-zinc-900 shadow-2xl sm:h-auto sm:max-h-[90dvh] sm:max-w-lg sm:rounded-xl sm:border sm:border-zinc-800">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-zinc-100">New Session</h2>
          <button
            type="button"
            aria-label="Close new session dialog"
            disabled={submitting}
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
          >
            ×
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto dark-scroll px-5 py-4">
            {/* Session Name */}
            <div>
              <label htmlFor="ns-name" className="mb-1 block text-xs font-medium text-zinc-300">
                Session name
              </label>
              <input
                id="ns-name"
                type="text"
                required
                maxLength={60}
                autoFocus
                disabled={submitting}
                value={name}
                onChange={(e) => {
                  setNameTouched(true);
                  setName(e.target.value);
                }}
                placeholder="e.g. api-refactor"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
              />
            </div>

            {/* Directory Segmented Control */}
            <div>
              <span className="mb-1.5 block text-xs font-medium text-zinc-300">Directory</span>
              <div
                role="group"
                aria-label="Directory mode"
                className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-1"
              >
                {DIR_MODE_OPTIONS.map((opt) => {
                  const selected = dirMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      disabled={submitting}
                      onClick={() => {
                        setDirMode(opt.value);
                        setError(null);
                      }}
                      className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                          : 'text-zinc-400 hover:text-zinc-200'
                      } disabled:opacity-50`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2.5 space-y-2.5">
                {dirMode === 'existing' && (
                  <DirPicker
                    value={existingDir}
                    onChange={setExistingDir}
                    disabled={submitting}
                  />
                )}

                {dirMode === 'new' && (
                  <>
                    <div>
                      <span className="mb-1 block text-[11px] text-zinc-400">
                        Parent directory
                      </span>
                      <DirPicker
                        value={newParentDir}
                        onChange={setNewParentDir}
                        disabled={submitting}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="ns-new-folder"
                        className="mb-1 block text-[11px] text-zinc-400"
                      >
                        New folder name
                      </label>
                      <input
                        id="ns-new-folder"
                        type="text"
                        disabled={submitting}
                        value={newFolder}
                        onChange={(e) => setNewFolder(e.target.value)}
                        placeholder="e.g. my-project"
                        className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                      />
                      {folderError && (
                        <p className="mt-1 text-[11px] text-red-400">{folderError}</p>
                      )}
                    </div>
                  </>
                )}

                {dirMode === 'clone' && (
                  <>
                    <div>
                      <label
                        htmlFor="ns-git-url"
                        className="mb-1 block text-[11px] text-zinc-400"
                      >
                        Git repository URL
                      </label>
                      <input
                        id="ns-git-url"
                        type="text"
                        disabled={submitting}
                        value={gitUrl}
                        onChange={(e) => handleGitUrlChange(e.target.value)}
                        placeholder="https://github.com/org/repo.git"
                        className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                      />
                      {gitUrlError && (
                        <p className="mt-1 text-[11px] text-red-400">{gitUrlError}</p>
                      )}
                    </div>
                    <div>
                      <span className="mb-1 block text-[11px] text-zinc-400">
                        Clone into parent directory
                      </span>
                      <DirPicker
                        value={cloneParentDir}
                        onChange={setCloneParentDir}
                        disabled={submitting}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="ns-clone-folder"
                        className="mb-1 block text-[11px] text-zinc-400"
                      >
                        Target folder name
                      </label>
                      <input
                        id="ns-clone-folder"
                        type="text"
                        disabled={submitting}
                        value={cloneFolder}
                        onChange={(e) => {
                          setCloneFolderTouched(true);
                          setCloneFolder(e.target.value);
                        }}
                        placeholder="repo-name"
                        className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                      />
                      {folderError && (
                        <p className="mt-1 text-[11px] text-red-400">{folderError}</p>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Model */}
            <div>
              <label htmlFor="ns-model" className="mb-1 block text-xs font-medium text-zinc-300">
                Model
              </label>
              {modelsLoaded && modelsUnavailable ? (
                <>
                  <input
                    id="ns-model"
                    type="text"
                    disabled={submitting}
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder="Default (agy setting)"
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                  />
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Model list unavailable — enter a model ID or leave blank for default.
                  </p>
                </>
              ) : (
                <select
                  id="ns-model"
                  disabled={submitting || !modelsLoaded}
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                >
                  <option value="">Default (agy setting)</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Mode Radio */}
            <fieldset disabled={submitting}>
              <legend className="mb-1.5 block text-xs font-medium text-zinc-300">Mode</legend>
              <div className="grid grid-cols-2 gap-2">
                {MODE_OPTIONS.map((opt) => (
                  <label
                    key={opt.value}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                      mode === opt.value
                        ? opt.value === 'skip-permissions'
                          ? 'border-red-700 bg-red-950/40 text-red-200'
                          : 'border-emerald-600 bg-emerald-950/30 text-zinc-100'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="ns-mode"
                      value={opt.value}
                      checked={mode === opt.value}
                      onChange={() => setMode(opt.value)}
                      className="accent-emerald-500"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
              {mode === 'skip-permissions' && (
                <p
                  role="note"
                  className="mt-1.5 rounded-md border border-red-900/80 bg-red-950/50 px-2.5 py-1.5 text-[11px] text-red-300"
                >
                  Warning: agent runs any command without asking.
                </p>
              )}
            </fieldset>

            {/* Resume Conversation */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor="ns-conversation"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Resume conversation
                </label>
                <button
                  type="button"
                  aria-label="Refresh conversations"
                  disabled={submitting || conversationsLoading}
                  onClick={() => void loadConversations()}
                  className="rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-50"
                >
                  {conversationsLoading ? 'Refreshing…' : 'Refresh'}
                </button>
              </div>

              {conversations.length > 20 && (
                <input
                  type="text"
                  aria-label="Filter conversations"
                  disabled={submitting}
                  value={conversationFilter}
                  onChange={(e) => setConversationFilter(e.target.value)}
                  placeholder="Filter conversations…"
                  className="mb-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                />
              )}

              <select
                id="ns-conversation"
                disabled={submitting}
                value={conversationId}
                onChange={(e) => setConversationId(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
              >
                <option value="">New conversation</option>
                {filteredConversations.map((conv) => (
                  <option key={conv.id} value={conv.id}>
                    {conv.title || conv.id} — {conv.modified} ({conv.status})
                  </option>
                ))}
              </select>

              {conversationsError && (
                <p className="mt-1 text-[11px] text-amber-400">{conversationsError}</p>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-900 bg-red-950/60 px-3 py-2 text-xs text-red-300"
              >
                {error}
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="flex shrink-0 justify-end gap-2 border-t border-zinc-800 px-5 py-3 bg-zinc-900">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting && dirMode === 'clone' && (
                <span
                  aria-hidden="true"
                  className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white"
                />
              )}
              {submitting ? (dirMode === 'clone' ? 'Cloning…' : 'Creating…') : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
