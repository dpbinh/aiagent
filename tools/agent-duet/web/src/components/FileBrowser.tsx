import type { DirEntry, Session } from '@agy-web/shared';
import {
  type ChangeEvent,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ApiRequestError, api } from '../api';
import { joinSessionPath } from '../paths';

const MIN_PANEL_WIDTH = 280;
const MAX_PANEL_WIDTH = 600;
const DEFAULT_PANEL_WIDTH = 340;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export function formatRelativeMtime(iso: string, nowMs = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString();
}

export interface FileBrowserProps {
  session: Session;
  onClose: () => void;
}

export function FileBrowser({ session, onClose }: FileBrowserProps) {
  const [currentPath, setCurrentPath] = useState('.');
  const [serverRelPath, setServerRelPath] = useState('');
  const [atRoot, setAtRoot] = useState(false);
  const [entries, setEntries] = useState<DirEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [panelWidth, setPanelWidth] = useState(DEFAULT_PANEL_WIDTH);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const requestSeqRef = useRef(0);

  const loadDir = useCallback(
    async (targetPath: string, opts: { revertOnForbiddenUp?: boolean } = {}) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);

      try {
        const listing = await api.listFiles(session.id, targetPath);
        if (seq !== requestSeqRef.current) return;
        setCurrentPath(targetPath);
        setServerRelPath(listing.path);
        setAtRoot(Boolean(listing.atRoot));
        setEntries(listing.entries);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        if (
          opts.revertOnForbiddenUp &&
          err instanceof ApiRequestError &&
          err.status === 403
        ) {
          setAtRoot(true);
        } else if (err instanceof ApiRequestError) {
          setError(err.message);
        } else {
          setError('Failed to load files');
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [session.id],
  );

  useEffect(() => {
    setCurrentPath('.');
    setServerRelPath('');
    setAtRoot(false);
    setUploadError(null);
    void loadDir('.');
  }, [session.id, loadDir]);

  const breadcrumbSegments = useMemo(() => {
    if (!serverRelPath) return [];
    return serverRelPath.split('/').filter(Boolean);
  }, [serverRelPath]);

  const handleGoUp = useCallback(() => {
    if (atRoot || loading) return;
    const nextPath = joinSessionPath(currentPath, '..');
    void loadDir(nextPath, { revertOnForbiddenUp: true });
  }, [atRoot, currentPath, loadDir, loading]);

  const handleEnterDir = useCallback(
    (name: string) => {
      if (loading) return;
      const nextPath = joinSessionPath(currentPath, name);
      void loadDir(nextPath);
    },
    [currentPath, loadDir, loading],
  );

  const performUpload = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0 || uploading) return;

      setUploading(true);
      setUploadProgress(0);
      setUploadError(null);

      try {
        await api.uploadFiles(session.id, files, currentPath, {
          overwrite: false,
          onProgress: (pct) => setUploadProgress(pct),
        });
        await loadDir(currentPath);
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 409) {
          const count = err.conflicts?.length ?? files.length;
          const confirmed = window.confirm(
            `Overwrite ${count} existing ${count === 1 ? 'file' : 'files'}?`,
          );
          if (confirmed) {
            try {
              setUploadProgress(0);
              await api.uploadFiles(session.id, files, currentPath, {
                overwrite: true,
                onProgress: (pct) => setUploadProgress(pct),
              });
              await loadDir(currentPath);
              return;
            } catch (retryErr) {
              setUploadError(
                retryErr instanceof ApiRequestError
                  ? retryErr.message
                  : 'Failed to overwrite files',
              );
              return;
            }
          }
          return;
        }

        if (err instanceof ApiRequestError && err.status === 413) {
          setUploadError(err.message || 'Uploaded file exceeds the maximum allowed size');
        } else if (err instanceof ApiRequestError) {
          setUploadError(err.message);
        } else {
          setUploadError('Upload failed');
        }
      } finally {
        setUploading(false);
        setUploadProgress(null);
      }
    },
    [currentPath, loadDir, session.id, uploading],
  );

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void performUpload(e.target.files);
    }
    e.target.value = '';
  };

  const handleDragEnter = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setDragActive(true);
  };

  const handleDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDragLeave = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragActive(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragActive(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void performUpload(e.dataTransfer.files);
    }
  };

  const handleResizeStart = (e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = panelWidth;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const delta = startX - moveEvent.clientX;
      const next = Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, startWidth + delta));
      setPanelWidth(next);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  return (
    <aside
      aria-label="Files panel"
      style={{ '--panel-width': `${panelWidth}px` } as React.CSSProperties}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`fixed inset-0 z-40 flex flex-col bg-zinc-900 text-xs text-zinc-200 md:relative md:inset-auto md:z-auto md:w-[var(--panel-width)] md:shrink-0 md:border-l md:border-zinc-800 ${
        dragActive ? 'ring-2 ring-inset ring-emerald-500 bg-emerald-950/20' : ''
      }`}
    >
      {/* Desktop resize handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize files panel"
        onMouseDown={handleResizeStart}
        className="hidden md:block absolute top-0 bottom-0 left-0 w-1 cursor-col-resize hover:bg-emerald-500/50"
      />

      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2.5">
        <div className="min-w-0">
          <span className="font-semibold uppercase tracking-wider text-zinc-300">Files</span>
          <span className="ml-2 truncate text-[11px] text-zinc-500">{session.name}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            aria-label="Upload files input"
            onChange={handleFileInputChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            Upload
          </button>
          <button
            type="button"
            aria-label="Refresh files"
            disabled={loading}
            onClick={() => void loadDir(currentPath)}
            title="Refresh"
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="23 4 23 10 17 10" />
              <polyline points="1 20 1 14 7 14" />
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Close files panel"
            onClick={onClose}
            className="rounded px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            ×
          </button>
        </div>
      </div>

      {/* Navigation / Breadcrumb */}
      <div className="flex shrink-0 items-center gap-1.5 border-b border-zinc-800 bg-zinc-950/60 px-2.5 py-1.5">
        <button
          type="button"
          aria-label="Parent directory"
          disabled={atRoot || loading}
          onClick={handleGoUp}
          title={atRoot ? 'At workspace root' : 'Go up (..)'}
          className="shrink-0 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          ..
        </button>

        <nav
          aria-label="File breadcrumb"
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto dark-scroll text-[11px]"
        >
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadDir('.')}
            className={`shrink-0 rounded px-1 py-0.5 font-medium ${
              !serverRelPath
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
            }`}
          >
            cwd
          </button>

          {breadcrumbSegments.map((seg, idx) => {
            const target = breadcrumbSegments.slice(0, idx + 1).join('/');
            const isLast = idx === breadcrumbSegments.length - 1;
            return (
              <span key={`${target}-${idx}`} className="flex shrink-0 items-center gap-1">
                <span className="text-zinc-600" aria-hidden="true">
                  /
                </span>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadDir(target)}
                  className={`max-w-[120px] truncate rounded px-1 py-0.5 ${
                    isLast
                      ? 'bg-zinc-800 font-medium text-zinc-100'
                      : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                  }`}
                  title={seg}
                >
                  {seg}
                </button>
              </span>
            );
          })}
        </nav>
      </div>

      {/* Upload Progress & Errors */}
      {uploading && uploadProgress !== null && (
        <div
          role="progressbar"
          aria-label="Upload progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={uploadProgress}
          className="shrink-0 border-b border-zinc-800 bg-zinc-950/70 px-3 py-2"
        >
          <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-300">
            <span>Uploading…</span>
            <span>{uploadProgress}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-emerald-500 transition-all"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      )}

      {uploadError && (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-red-900/70 bg-red-950/60 px-3 py-2 text-[11px] text-red-300"
        >
          <span>{uploadError}</span>
          <button
            type="button"
            aria-label="Dismiss upload error"
            onClick={() => setUploadError(null)}
            className="shrink-0 text-red-200 hover:text-white"
          >
            ×
          </button>
        </div>
      )}

      {dragActive && (
        <div className="shrink-0 border-b border-emerald-700/60 bg-emerald-950/40 px-3 py-1.5 text-center text-[11px] font-medium text-emerald-300">
          Drop files to upload here
        </div>
      )}

      {/* Listing */}
      <div className="flex-1 overflow-y-auto dark-scroll p-2">
        {loading && (
          <div className="py-8 text-center text-zinc-400">Loading files…</div>
        )}

        {!loading && error && (
          <div role="alert" className="rounded-lg border border-red-900/70 bg-red-950/40 p-3 text-red-300">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => void loadDir(currentPath)}
              className="mt-2 rounded border border-red-800 px-2 py-0.5 text-[11px] text-red-200 hover:bg-red-900/50"
            >
              Retry
            </button>
          </div>
        )}

        {!loading && !error && entries.length === 0 && (
          <div className="py-10 text-center text-zinc-500">
            Directory is empty. Drag files here or click Upload.
          </div>
        )}

        {!loading && !error && entries.length > 0 && (
          <ul className="space-y-0.5">
            {entries.map((entry) => {
              const entryRelPath = joinSessionPath(currentPath, entry.name);
              const mtimeLabel = formatRelativeMtime(entry.mtime);

              if (entry.type === 'dir') {
                return (
                  <li key={entry.name}>
                    <button
                      type="button"
                      onClick={() => handleEnterDir(entry.name)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-zinc-200 hover:bg-zinc-800/80 focus:bg-zinc-800 focus:outline-none"
                    >
                      <svg
                        className="h-4 w-4 shrink-0 text-amber-400/90"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        aria-hidden="true"
                      >
                        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                      </svg>
                      <span className="min-w-0 flex-1 truncate font-medium">{entry.name}</span>
                      <span className="shrink-0 text-[10px] text-zinc-500">{mtimeLabel}</span>
                    </button>
                  </li>
                );
              }

              if (entry.type === 'symlink') {
                return (
                  <li
                    key={entry.name}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-zinc-500"
                    title="Broken or restricted symlink"
                  >
                    <svg
                      className="h-4 w-4 shrink-0 text-zinc-600"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      aria-hidden="true"
                    >
                      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                    </svg>
                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                    <span className="shrink-0 text-[10px] text-zinc-600">symlink</span>
                  </li>
                );
              }

              const downloadHref = api.downloadFileUrl(session.id, entryRelPath);
              return (
                <li key={entry.name}>
                  <a
                    href={downloadHref}
                    download={entry.name}
                    aria-label={`Download ${entry.name}`}
                    title={`Download ${entry.name}`}
                    className="group flex items-center gap-2 rounded-md px-2 py-1.5 text-zinc-200 hover:bg-zinc-800/80 focus:bg-zinc-800 focus:outline-none"
                  >
                    <svg
                      className="h-4 w-4 shrink-0 text-zinc-400"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      aria-hidden="true"
                    >
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <polyline points="14 2 14 8 20 8" />
                    </svg>
                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                    <span className="shrink-0 text-[10px] text-zinc-500">
                      {formatBytes(entry.size)}
                    </span>
                    <span className="hidden sm:inline shrink-0 text-[10px] text-zinc-500">
                      {mtimeLabel}
                    </span>
                    <svg
                      className="h-3.5 w-3.5 shrink-0 text-zinc-500 group-hover:text-zinc-100"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      aria-hidden="true"
                    >
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
