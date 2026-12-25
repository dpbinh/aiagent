import type { Session } from '@agy-web/shared';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';

export interface TabBarProps {
  sessions: Session[];
  activeId: string | null;
  unread: (id: string) => boolean;
  onSelect: (id: string) => void;
  onRename: (id: string, name: string) => Promise<unknown> | void;
  onDetach: (id: string) => Promise<unknown> | void;
  onKill: (id: string) => Promise<unknown> | void;
}

export function TabBar({
  sessions,
  activeId,
  unread,
  onSelect,
  onRename,
  onDetach,
  onKill,
}: TabBarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const openTabs = sessions
    .filter((s) => s.view === 'open')
    .sort((a, b) => a.order - b.order);

  useEffect(() => {
    if (editingId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingId]);

  function startEditing(session: Session) {
    setEditingId(session.id);
    setDraftName(session.name);
  }

  function cancelEditing() {
    setEditingId(null);
    setDraftName('');
  }

  function commitEditing(session: Session) {
    const trimmed = draftName.trim();
    setEditingId(null);
    if (trimmed.length >= 1 && trimmed.length <= 60 && trimmed !== session.name) {
      void onRename(session.id, trimmed);
    }
  }

  function handleEditKeyDown(e: KeyboardEvent<HTMLInputElement>, session: Session) {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitEditing(session);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelEditing();
    }
  }

  function handleKillClick(session: Session) {
    const confirmed = window.confirm(
      `Kill session "${session.name}"? The agent process will be terminated.`,
    );
    if (confirmed) {
      void onKill(session.id);
    }
  }

  if (openTabs.length === 0) {
    return (
      <div
        role="tablist"
        aria-label="Open sessions"
        className="flex flex-1 min-w-0 items-center px-3 text-xs text-zinc-500 select-none"
      >
        No open tabs
      </div>
    );
  }

  return (
    <div
      role="tablist"
      aria-label="Open sessions"
      className="flex flex-1 min-w-0 items-stretch overflow-x-auto dark-scroll"
    >
      {openTabs.map((session) => {
        const isActive = session.id === activeId;
        const isStopped = session.status === 'stopped';
        const hasUnread = !isStopped && unread(session.id);
        const isEditing = editingId === session.id;

        return (
          <div
            key={session.id}
            role="tab"
            aria-selected={isActive}
            tabIndex={0}
            onClick={() => onSelect(session.id)}
            onDoubleClick={() => startEditing(session)}
            onMouseDown={(e) => {
              if (e.button === 1) {
                e.preventDefault();
              }
            }}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                void onDetach(session.id);
              }
            }}
            onKeyDown={(e) => {
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onSelect(session.id);
              }
            }}
            className={`group flex shrink-0 max-w-[220px] items-center gap-2 border-r border-zinc-800 px-3 py-2 text-xs cursor-pointer select-none transition-colors ${
              isActive
                ? 'bg-zinc-900 text-zinc-100 border-b-2 border-b-emerald-400'
                : 'bg-zinc-950 text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200 border-b-2 border-b-transparent'
            }`}
          >
            {isStopped ? (
              <span
                aria-label="Stopped"
                title="Session stopped"
                className="h-2 w-2 shrink-0 rounded-full bg-zinc-500"
              />
            ) : hasUnread ? (
              <span
                data-unread="true"
                aria-label="Unread activity"
                title="Unread activity"
                className="h-2 w-2 shrink-0 rounded-full bg-amber-400 animate-unread"
              />
            ) : (
              <span
                aria-label="Running"
                title="Running"
                className="h-2 w-2 shrink-0 rounded-full bg-emerald-500"
              />
            )}

            {isEditing ? (
              <input
                ref={inputRef}
                aria-label={`Rename ${session.name}`}
                type="text"
                value={draftName}
                maxLength={60}
                onChange={(e) => setDraftName(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => handleEditKeyDown(e, session)}
                onBlur={() => commitEditing(session)}
                className="w-28 rounded border border-emerald-500 bg-zinc-950 px-1.5 py-0.5 text-xs text-zinc-100 focus:outline-none"
              />
            ) : (
              <span className="truncate font-medium" title={session.name}>
                {session.name}
              </span>
            )}

            <div className="ml-1 flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                aria-label={`Detach ${session.name}`}
                title="Detach tab"
                onClick={(e) => {
                  e.stopPropagation();
                  void onDetach(session.id);
                }}
                className="rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 focus:outline-none focus:ring-1 focus:ring-zinc-600"
              >
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                  <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              </button>
              <button
                type="button"
                aria-label={`Close ${session.name}`}
                title="Kill session"
                onClick={(e) => {
                  e.stopPropagation();
                  handleKillClick(session);
                }}
                className="rounded p-0.5 text-zinc-500 hover:bg-red-950/70 hover:text-red-300 focus:outline-none focus:ring-1 focus:ring-red-500"
              >
                <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
