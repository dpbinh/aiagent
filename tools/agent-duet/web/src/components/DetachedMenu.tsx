import type { Session, WorkState } from '@agy-web/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { StatusDot } from './StatusDot';

export interface DetachedMenuProps {
  sessions: Session[];
  unread: (id: string) => boolean;
  workState?: (id: string) => WorkState | undefined;
  onOpenSession: (id: string) => Promise<unknown> | void;
  onRestart: (id: string) => Promise<unknown> | void;
}

function formatShortCwd(cwd: string): string {
  if (!cwd) return '.';
  const normalized = cwd.replace(/\/+$/, '');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 2) return normalized || '/';
  return `…/${parts.slice(-2).join('/')}`;
}

export function DetachedMenu({
  sessions,
  unread,
  workState,
  onOpenSession,
  onRestart,
}: DetachedMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const detached = sessions
    .filter((s) => s.view === 'detached')
    .sort((a, b) => a.order - b.order);

  const hasDetached = detached.length > 0;
  const liveDetached = detached.filter((s) => s.status !== 'stopped');
  const anyWaitingOrUnread = liveDetached.some((s) => {
    const ws = workState?.(s.id);
    return ws === 'waiting' || (ws === undefined && unread(s.id));
  });
  const anyError = !anyWaitingOrUnread && liveDetached.some((s) => workState?.(s.id) === 'error');
  const anyDone =
    !anyWaitingOrUnread && !anyError && liveDetached.some((s) => workState?.(s.id) === 'done');

  useEffect(() => {
    if (!hasDetached) setOpen(false);
  }, [hasDetached]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!hasDetached) return null;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium transition-colors ${
          open ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
        }`}
      >
        {anyWaitingOrUnread && (
          <span
            data-unread="true"
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-unread"
          />
        )}
        {anyError && (
          <span
            data-status="error"
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-rose-500"
          />
        )}
        {anyDone && (
          <span
            data-status="done"
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-sky-400"
          />
        )}
        Detached ({detached.length})
        {anyWaitingOrUnread && <span className="sr-only">, waiting for input</span>}
        {anyError && <span className="sr-only">, error</span>}
        {anyDone && <span className="sr-only">, done</span>}
      </button>

      {open && (
        <div
          id={panelId}
          role="region"
          aria-label="Detached sessions"
          className="absolute left-0 top-full z-30 mt-1 max-h-80 w-64 max-w-[calc(100vw-1rem)] overflow-y-auto dark-scroll rounded-lg border border-zinc-800 bg-zinc-900 p-1 text-zinc-200 shadow-xl sm:left-auto sm:right-0"
        >
          <ul className="space-y-1">
            {detached.map((session) => {
              const isStopped = session.status === 'stopped';
              const hasUnread = !isStopped && unread(session.id);

              return (
                <li
                  key={session.id}
                  className="flex items-start justify-between gap-2 rounded-md transition-colors hover:bg-zinc-800/60"
                >
                  <button
                    type="button"
                    onClick={() => {
                      void onOpenSession(session.id);
                      setOpen(false);
                    }}
                    className="min-w-0 flex-1 px-2.5 py-2 text-left text-zinc-300 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-600"
                  >
                    <span className="flex items-center gap-1.5">
                      <StatusDot
                        stopped={isStopped}
                        workState={workState?.(session.id)}
                        unread={hasUnread}
                      />
                      <span className="truncate text-xs font-medium">{session.name}</span>
                    </span>
                    <span
                      className="mt-0.5 block truncate pl-3.5 text-[11px] text-zinc-500"
                      title={session.cwd}
                    >
                      {formatShortCwd(session.cwd)}
                      {session.model ? ` · ${session.model}` : ''}
                    </span>
                  </button>

                  {isStopped && (
                    <button
                      type="button"
                      aria-label={`Restart ${session.name}`}
                      onClick={() => void onRestart(session.id)}
                      className="m-2 shrink-0 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-emerald-300 hover:border-emerald-500 hover:bg-zinc-700 focus:outline-none focus:ring-1 focus:ring-emerald-400"
                    >
                      Restart
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
