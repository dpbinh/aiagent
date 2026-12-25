import type { DirEntry } from '@agy-web/shared';
import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError, api } from '../api';
import { joinRelPath, normalizeRelPath } from '../paths';

export interface DirPickerProps {
  value: string;
  onChange: (path: string) => void;
  disabled?: boolean;
}

function formatDisplayPath(rel: string): string {
  const norm = normalizeRelPath(rel);
  return norm ? `workspace / ${norm.split('/').join(' / ')}` : 'workspace';
}

export function DirPicker({ value, onChange, disabled = false }: DirPickerProps) {
  const normalizedValue = normalizeRelPath(value);
  const [browsingPath, setBrowsingPath] = useState(normalizedValue);
  const [entries, setEntries] = useState<DirEntry[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    setBrowsingPath(normalizeRelPath(value));
  }, [value]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    api
      .listDirs(browsingPath, showHidden)
      .then((res) => {
        if (!active) return;
        setEntries(res.entries);
      })
      .catch((err) => {
        if (!active) return;
        setEntries([]);
        if (err instanceof ApiRequestError) {
          setError(err.message);
        } else {
          setError('Failed to load directories');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [browsingPath, showHidden, reloadNonce]);

  const segments = browsingPath ? browsingPath.split('/').filter(Boolean) : [];
  const isSelected = browsingPath === normalizedValue;

  const handleSelectCurrent = useCallback(() => {
    if (disabled) return;
    onChange(browsingPath);
  }, [browsingPath, disabled, onChange]);

  return (
    <div
      aria-label="Directory picker"
      className="rounded-lg border border-zinc-700 bg-zinc-950 text-xs text-zinc-200"
    >
      {/* Breadcrumb + Hidden toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-2.5 py-2">
        <nav aria-label="Directory breadcrumb" className="flex flex-wrap items-center gap-1 min-w-0">
          <button
            type="button"
            disabled={disabled}
            onClick={() => setBrowsingPath('')}
            className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
              segments.length === 0
                ? 'text-zinc-100 bg-zinc-800'
                : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
            } disabled:opacity-50`}
          >
            workspace
          </button>
          {segments.map((seg, idx) => {
            const target = segments.slice(0, idx + 1).join('/');
            const isLast = idx === segments.length - 1;
            return (
              <span key={target} className="flex items-center gap-1 min-w-0">
                <span className="text-zinc-600" aria-hidden="true">
                  /
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setBrowsingPath(target)}
                  className={`max-w-[140px] truncate rounded px-1.5 py-0.5 font-medium transition-colors ${
                    isLast
                      ? 'text-zinc-100 bg-zinc-800'
                      : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100'
                  } disabled:opacity-50`}
                  title={seg}
                >
                  {seg}
                </button>
              </span>
            );
          })}
        </nav>

        <label className="flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer select-none shrink-0">
          <input
            type="checkbox"
            checked={showHidden}
            disabled={disabled}
            onChange={(e) => setShowHidden(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
          />
          Hidden
        </label>
      </div>

      {/* Directory list */}
      <div className="max-h-40 min-h-[96px] overflow-y-auto dark-scroll p-1.5">
        {loading && (
          <div className="flex items-center justify-center py-6 text-zinc-400">
            Loading folders…
          </div>
        )}

        {!loading && error && (
          <div role="alert" className="flex flex-col items-start gap-2 rounded-md border border-red-900/70 bg-red-950/40 p-2.5 text-red-300">
            <span>{error}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => setReloadNonce((n) => n + 1)}
              className="rounded border border-red-800 px-2 py-0.5 text-[11px] text-red-200 hover:bg-red-900/50"
            >
              Retry
            </button>
          </div>
        )}

        {!loading && !error && entries.length === 0 && (
          <div className="py-6 text-center text-zinc-500">No subdirectories</div>
        )}

        {!loading && !error && entries.length > 0 && (
          <ul className="space-y-0.5">
            {entries.map((entry) => (
              <li key={entry.name}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setBrowsingPath(joinRelPath(browsingPath, entry.name))}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-zinc-200 hover:bg-zinc-800/80 focus:bg-zinc-800 focus:outline-none disabled:opacity-50"
                >
                  <svg
                    className="h-3.5 w-3.5 shrink-0 text-amber-400/90"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                  </svg>
                  <span className="truncate">{entry.name}</span>
                  {entry.type === 'symlink' && (
                    <span className="ml-auto shrink-0 text-[10px] text-zinc-500">link</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Footer: Selected indicator + Use this folder */}
      <div className="flex items-center justify-between gap-2 border-t border-zinc-800 px-2.5 py-2 bg-zinc-900/60 rounded-b-lg">
        <span className="truncate text-[11px] text-zinc-400" title={formatDisplayPath(normalizedValue)}>
          Selected:{' '}
          <span className="text-zinc-200 font-medium">{formatDisplayPath(normalizedValue)}</span>
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={handleSelectCurrent}
          className={`shrink-0 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
            isSelected
              ? 'border border-emerald-700 bg-emerald-950/60 text-emerald-300'
              : 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
          } disabled:opacity-50`}
        >
          Use this folder
        </button>
      </div>
    </div>
  );
}
