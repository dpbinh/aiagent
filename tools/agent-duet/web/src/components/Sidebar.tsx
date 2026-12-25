import type { Session, SessionStatus } from '@agy-web/shared';

export interface SidebarProps {
  sessions: Session[];
  activeId: string | null;
  maxSessions: number;
  unread: (id: string) => boolean;
  onOpenSession: (id: string) => Promise<unknown> | void;
  onRestart: (id: string) => Promise<unknown> | void;
  onNewSession: () => void;
  onCloseDrawer?: () => void;
}

function formatShortCwd(cwd: string): string {
  if (!cwd) return '.';
  const normalized = cwd.replace(/\/+$/, '');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 2) return normalized || '/';
  return `…/${parts.slice(-2).join('/')}`;
}

interface SectionConfig {
  status: SessionStatus;
  label: string;
}

const SECTIONS: SectionConfig[] = [
  { status: 'open', label: 'Open' },
  { status: 'detached', label: 'Detached' },
  { status: 'stopped', label: 'Stopped' },
];

export function Sidebar({
  sessions,
  activeId,
  maxSessions,
  unread,
  onOpenSession,
  onRestart,
  onNewSession,
  onCloseDrawer,
}: SidebarProps) {
  const liveCount = sessions.filter((s) => s.status !== 'stopped').length;

  return (
    <aside
      aria-label="Sessions sidebar"
      className="flex h-full w-60 shrink-0 flex-col border-r border-zinc-800 bg-zinc-900/95 text-zinc-200"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Sessions
          </span>
          <span
            aria-label={`Running sessions ${liveCount} of ${maxSessions}`}
            className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-300"
          >
            {liveCount}/{maxSessions}
          </span>
        </div>

        <button
          type="button"
          aria-label="New session"
          onClick={() => {
            onNewSession();
            onCloseDrawer?.();
          }}
          className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 transition-colors"
        >
          + New
        </button>
      </div>

      <div className="flex-1 overflow-y-auto dark-scroll px-2 py-2 space-y-4">
        {sessions.length === 0 && (
          <p className="px-2 py-4 text-xs text-zinc-500">
            No sessions yet. Create one to start agy.
          </p>
        )}

        {SECTIONS.map(({ status, label }) => {
          const items = sessions
            .filter((s) => s.status === status)
            .sort((a, b) => a.order - b.order);

          if (items.length === 0) return null;

          return (
            <section key={status} aria-label={label}>
              <h2 className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                {label}
              </h2>
              <ul className="space-y-1">
                {items.map((session) => {
                  const isActive = session.id === activeId;
                  const isStopped = session.status === 'stopped';
                  const hasUnread = !isStopped && unread(session.id);

                  return (
                    <li key={session.id}>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          void onOpenSession(session.id);
                          onCloseDrawer?.();
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            void onOpenSession(session.id);
                            onCloseDrawer?.();
                          }
                        }}
                        className={`flex items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left cursor-pointer transition-colors ${
                          isActive
                            ? 'bg-zinc-800 text-zinc-100'
                            : 'text-zinc-300 hover:bg-zinc-800/60'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${
                                isStopped
                                  ? 'bg-zinc-500'
                                  : hasUnread
                                    ? 'bg-amber-400 animate-unread'
                                    : 'bg-emerald-500'
                              }`}
                            />
                            <span className="truncate text-xs font-medium">{session.name}</span>
                          </div>
                          <div
                            className="mt-0.5 truncate pl-3.5 text-[11px] text-zinc-500"
                            title={session.cwd}
                          >
                            {formatShortCwd(session.cwd)}
                            {session.model ? ` · ${session.model}` : ''}
                          </div>
                        </div>

                        {isStopped && (
                          <button
                            type="button"
                            aria-label={`Restart ${session.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void onRestart(session.id);
                            }}
                            className="shrink-0 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-emerald-300 hover:border-emerald-500 hover:bg-zinc-700 focus:outline-none focus:ring-1 focus:ring-emerald-400"
                          >
                            Restart
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </aside>
  );
}
