import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { DetachedMenu } from './components/DetachedMenu';
import { FileBrowser } from './components/FileBrowser';
import { Login } from './components/Login';
import { MobileKeyBar } from './components/MobileKeyBar';
import { NewSessionModal } from './components/NewSessionModal';
import { TabBar } from './components/TabBar';
import { TerminalPane, type TerminalPaneHandle } from './components/TerminalPane';
import { useSessions } from './useSessions';

type AuthState = 'loading' | 'unauthenticated' | 'authenticated';

export function App() {
  const [authState, setAuthState] = useState<AuthState>('loading');
  const [filesOpen, setFilesOpen] = useState(false);
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [ctrlLatched, setCtrlLatched] = useState(false);

  const terminalRefs = useRef<Map<string, TerminalPaneHandle>>(new Map());

  useEffect(() => {
    let active = true;
    api
      .getMe()
      .then(() => {
        if (active) setAuthState('authenticated');
      })
      .catch(() => {
        if (active) setAuthState('unauthenticated');
      });

    const onAuthRequired = () => {
      setAuthState('unauthenticated');
    };
    window.addEventListener('auth:required', onAuthRequired);
    return () => {
      active = false;
      window.removeEventListener('auth:required', onAuthRequired);
    };
  }, []);

  const {
    sessions,
    activeId,
    maxSessions,
    unread,
    workState,
    select,
    create,
    rename,
    setView,
    kill,
    restart,
  } = useSessions({ enabled: authState === 'authenticated' });

  const activeSession =
    sessions.find((s) => s.id === activeId && s.view === 'open') ?? null;
  const canBrowseFiles = Boolean(activeSession && activeSession.status !== 'stopped');

  useEffect(() => {
    if (!canBrowseFiles) {
      setFilesOpen(false);
    }
  }, [canBrowseFiles]);

  useEffect(() => {
    if (authState !== 'authenticated') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'e') {
        if (!canBrowseFiles) return;
        e.preventDefault();
        e.stopPropagation();
        setFilesOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [authState, canBrowseFiles]);

  const consumeCtrlLatch = useCallback(() => {
    setCtrlLatched(false);
  }, []);

  const handleSendMobileInput = useCallback(
    (seq: string) => {
      if (!activeId) return;
      const pane = terminalRefs.current.get(activeId);
      pane?.sendInput(seq);
      pane?.focus();
    },
    [activeId],
  );

  async function handleLogout() {
    await api.logout().catch(() => {});
    setAuthState('unauthenticated');
  }

  if (authState === 'loading') {
    return (
      <div className="h-dvh flex items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        Loading…
      </div>
    );
  }

  if (authState === 'unauthenticated') {
    return <Login onSuccess={() => setAuthState('authenticated')} />;
  }

  const openTabs = sessions.filter((s) => s.view === 'open');
  const liveCount = sessions.filter((s) => s.status !== 'stopped').length;

  return (
    <div className="h-dvh flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Top Bar */}
      <header className="flex h-10 shrink-0 items-stretch border-b border-zinc-800 bg-zinc-950">
        <TabBar
          sessions={sessions}
          activeId={activeId}
          unread={unread}
          workState={workState}
          onSelect={select}
          onRename={rename}
          onDetach={(id) => setView(id, 'detached')}
          onKill={kill}
        />

        <div className="flex shrink-0 items-center gap-0.5 border-l border-zinc-800 px-1 sm:gap-1 sm:px-2">
          <DetachedMenu
            sessions={sessions}
            unread={unread}
            workState={workState}
            onOpenSession={(id) => setView(id, 'open')}
            onRestart={restart}
          />
          <span
            aria-label={`Running sessions ${liveCount} of ${maxSessions}`}
            title="Running sessions"
            className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-300"
          >
            {liveCount}/{maxSessions}
          </span>
          <button
            type="button"
            aria-label="New session"
            onClick={() => setNewModalOpen(true)}
            className="rounded px-2 py-1 text-xs font-medium text-emerald-400 hover:bg-zinc-900"
          >
            + New
          </button>
          <button
            type="button"
            aria-label="Toggle files panel"
            aria-pressed={filesOpen && canBrowseFiles}
            disabled={!canBrowseFiles}
            title={
              canBrowseFiles
                ? 'Toggle files panel (Ctrl+Shift+E)'
                : 'Select a running session to browse files'
            }
            onClick={() => setFilesOpen((v) => !v)}
            className={`rounded px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              filesOpen && canBrowseFiles
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
            }`}
          >
            Files
          </button>
          <button
            type="button"
            aria-label="Logout"
            onClick={() => void handleLogout()}
            className="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
          >
            Logout
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {/* Terminal Stage — keep all open tabs mounted */}
        <main className="relative flex flex-1 flex-col min-w-0 min-h-0 bg-zinc-950">
          {openTabs.length === 0 && (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
              <p className="text-sm text-zinc-400">No open terminal tabs.</p>
              <button
                type="button"
                onClick={() => setNewModalOpen(true)}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
              >
                Create New Session
              </button>
            </div>
          )}

          {openTabs.map((session) => {
            const isActive = session.id === activeId;
            return (
              <div
                key={session.id}
                className={isActive ? 'flex flex-1 min-h-0 flex-col' : 'hidden'}
              >
                <TerminalPane
                  ref={(handle) => {
                    if (handle) {
                      terminalRefs.current.set(session.id, handle);
                    } else {
                      terminalRefs.current.delete(session.id);
                    }
                  }}
                  session={session}
                  visible={isActive}
                  ctrlLatched={ctrlLatched}
                  onConsumeCtrlLatch={consumeCtrlLatch}
                  onRestart={restart}
                />
              </div>
            );
          })}
        </main>

        {/* Right FileBrowser panel */}
        {filesOpen && activeSession && activeSession.status !== 'stopped' && (
          <FileBrowser
            key={activeSession.id}
            session={activeSession}
            onClose={() => setFilesOpen(false)}
          />
        )}
      </div>

      {/* Mobile Virtual Key Bar */}
      <MobileKeyBar
        ctrlLatched={ctrlLatched}
        onToggleCtrl={() => setCtrlLatched((v) => !v)}
        onConsumeCtrl={consumeCtrlLatch}
        onSendInput={handleSendMobileInput}
      />

      {newModalOpen && (
        <NewSessionModal onClose={() => setNewModalOpen(false)} onCreate={create} />
      )}
    </div>
  );
}
