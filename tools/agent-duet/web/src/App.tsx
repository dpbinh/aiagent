import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { FileBrowser } from './components/FileBrowser';
import { Login } from './components/Login';
import { MobileKeyBar } from './components/MobileKeyBar';
import { NewSessionModal } from './components/NewSessionModal';
import { Sidebar } from './components/Sidebar';
import { TabBar } from './components/TabBar';
import { TerminalPane, type TerminalPaneHandle } from './components/TerminalPane';
import { useSessions } from './useSessions';

type AuthState = 'loading' | 'unauthenticated' | 'authenticated';

export function App() {
  const [authState, setAuthState] = useState<AuthState>('loading');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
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

  const handleOpenFromSidebar = useCallback(
    async (id: string) => {
      const target = sessions.find((s) => s.id === id);
      if (!target) return;
      if (target.view !== 'open') {
        await setView(id, 'open');
      } else {
        select(id);
      }
    },
    [sessions, setView, select],
  );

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

  return (
    <div className="h-dvh flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Top Bar */}
      <header className="flex h-10 shrink-0 items-stretch border-b border-zinc-800 bg-zinc-950">
        {/* Mobile sidebar drawer toggle */}
        <button
          type="button"
          aria-label="Open sessions menu"
          onClick={() => setMobileDrawerOpen((v) => !v)}
          className="md:hidden flex items-center justify-center border-r border-zinc-800 px-3 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>

        {/* Desktop sidebar collapse toggle */}
        <button
          type="button"
          aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          onClick={() => setSidebarOpen((v) => !v)}
          className="hidden md:flex items-center justify-center border-r border-zinc-800 px-3 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <line x1="9" y1="3" x2="9" y2="21" />
          </svg>
        </button>

        <TabBar
          sessions={sessions}
          activeId={activeId}
          unread={unread}
          onSelect={select}
          onRename={rename}
          onDetach={(id) => setView(id, 'detached')}
          onKill={kill}
        />

        <div className="flex shrink-0 items-center gap-1 border-l border-zinc-800 px-2">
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
        {/* Desktop Sidebar */}
        {sidebarOpen && (
          <div className="hidden md:flex shrink-0">
            <Sidebar
              sessions={sessions}
              activeId={activeId}
              maxSessions={maxSessions}
              unread={unread}
              onOpenSession={handleOpenFromSidebar}
              onRestart={restart}
              onNewSession={() => setNewModalOpen(true)}
            />
          </div>
        )}

        {/* Mobile Sidebar Drawer */}
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-40 flex md:hidden">
            <div
              className="fixed inset-0 bg-black/60"
              onClick={() => setMobileDrawerOpen(false)}
              aria-hidden="true"
            />
            <div className="relative z-10 flex h-full">
              <Sidebar
                sessions={sessions}
                activeId={activeId}
                maxSessions={maxSessions}
                unread={unread}
                onOpenSession={handleOpenFromSidebar}
                onRestart={restart}
                onNewSession={() => setNewModalOpen(true)}
                onCloseDrawer={() => setMobileDrawerOpen(false)}
              />
            </div>
          </div>
        )}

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
