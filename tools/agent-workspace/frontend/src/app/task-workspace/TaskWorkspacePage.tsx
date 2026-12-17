import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  FileDiff,
  FolderGit2,
  Info,
  Loader2,
  Play,
  Terminal,
} from 'lucide-react';
import { toast } from 'sonner';
import { ActivityPanel } from '@/components/agent-activity/ActivityPanel';
import { ConversationPanel } from '@/components/agent-chat/ConversationPanel';
import { DiffPanel } from '@/components/diff-viewer/DiffPanel';
import { GitPanel } from '@/components/diff-viewer/GitPanel';
import { SessionHeader } from '@/components/session-status/SessionHeader';
import { SessionInfoPanel } from '@/components/session-status/SessionInfoPanel';
import { TerminalPanel } from '@/components/terminal/TerminalPanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  useSessionStore,
  useSessionStream,
  type SessionChatMessage,
} from '@/features/sessions/useSessionStore';
import { queryKeys, useRepositoriesQuery } from '@/features/tasks/useBoardStore';
import { generateUuid } from '@/lib/utils';
import { apiClient } from '@/services/api/client';
import type { ResolvePermissionRequest } from '@/types/workspace';

type RightTab = 'activity' | 'terminal' | 'diff' | 'git' | 'info';

export function TaskWorkspacePage() {
  const { taskId = '' } = useParams();
  const queryClient = useQueryClient();
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<RightTab>('activity');

  const taskQuery = useQuery({
    queryKey: queryKeys.task(taskId),
    queryFn: () => apiClient.getTask(taskId),
    enabled: Boolean(taskId),
  });

  const sessionsQuery = useQuery({
    queryKey: ['task-sessions', taskId],
    queryFn: () => apiClient.listTaskSessions(taskId),
    enabled: Boolean(taskId),
  });

  const repositoriesQuery = useRepositoriesQuery();

  const task = taskQuery.data;
  const sessions = sessionsQuery.data ?? [];

  useEffect(() => {
    setSelectedSessionId(null);
  }, [taskId]);

  useEffect(() => {
    if (selectedSessionId) return;
    if (task?.activeSessionId) {
      setSelectedSessionId(task.activeSessionId);
      return;
    }
    if (sessions.length > 0) {
      setSelectedSessionId(sessions[0].id);
    }
  }, [selectedSessionId, task?.activeSessionId, sessions]);

  const repository = useMemo(
    () => repositoriesQuery.data?.find((r) => r.id === task?.repositoryId),
    [repositoriesQuery.data, task?.repositoryId]
  );

  const sessionState = useSessionStream(selectedSessionId);

  const invalidateTaskAndSessions = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.task(taskId) });
    void queryClient.invalidateQueries({ queryKey: ['task-sessions', taskId] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.board() });
  };

  const stopMutation = useMutation({
    mutationFn: (sessionId: string) => apiClient.cancelSession(sessionId),
    onSuccess: (updated) => {
      useSessionStore.getState().hydrateSession(updated);
      invalidateTaskAndSessions();
      toast.success('Session stop requested');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to stop session');
    },
  });

  const resumeMutation = useMutation({
    mutationFn: (sessionId: string) => apiClient.resumeSession(sessionId),
    onSuccess: (updated) => {
      useSessionStore.getState().hydrateSession(updated);
      invalidateTaskAndSessions();
      toast.success('Session reconnected');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to resume session');
    },
  });

  const createSessionMutation = useMutation({
    mutationFn: () => apiClient.createSession(taskId),
    onSuccess: (created) => {
      useSessionStore.getState().hydrateSession(created);
      setSelectedSessionId(created.id);
      invalidateTaskAndSessions();
      toast.success('New agent session started');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to start session');
    },
  });

  const moveToReviewMutation = useMutation({
    mutationFn: () =>
      apiClient.transitionTask(taskId, {
        targetStatus: 'REVIEW',
      }),
    onSuccess: () => {
      invalidateTaskAndSessions();
      toast.success('Task moved to Review');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to move task to Review');
    },
  });

  const handleSendMessage = async (content: string) => {
    if (!selectedSessionId) return;
    const localId = `local-${generateUuid()}`;
    const store = useSessionStore.getState();
    store.addOptimisticMessage(selectedSessionId, localId, content);

    try {
      const saved = await apiClient.sendMessage(selectedSessionId, { content });
      useSessionStore.getState().markOptimisticMessageSent(selectedSessionId, localId, saved);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to deliver message';
      useSessionStore.getState().markOptimisticMessageFailed(selectedSessionId, localId, msg);
      toast.error(msg);
    }
  };

  const handleRetryMessage = async (failedMessage: SessionChatMessage) => {
    if (!selectedSessionId) return;
    useSessionStore.getState().removeOptimisticMessage(selectedSessionId, failedMessage.id);
    await handleSendMessage(failedMessage.content);
  };

  const handleResolvePermission = async (request: ResolvePermissionRequest) => {
    if (!selectedSessionId) return;
    try {
      const updated = await apiClient.resolvePermission(selectedSessionId, request);
      useSessionStore.getState().hydrateSession(updated);
      toast.success(
        request.decision === 'APPROVE' ? 'Permission approved' : 'Permission denied'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to resolve permission');
    }
  };

  const handleClearTerminal = () => {
    if (selectedSessionId) {
      useSessionStore.getState().clearTerminalView(selectedSessionId);
    }
  };

  if (taskQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-zinc-400">
        <div className="flex items-center gap-2 text-sm">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
          Loading task workspace…
        </div>
      </div>
    );
  }

  if (taskQuery.isError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 p-6 text-center text-zinc-300">
        <p className="text-sm font-semibold text-red-400">Failed to load task</p>
        <p className="mt-1 text-xs text-zinc-500">
          {taskQuery.error instanceof Error ? taskQuery.error.message : 'Unknown error'}
        </p>
      </div>
    );
  }

  const effectiveSession = sessionState?.detail ?? null;
  const effectiveStatus = sessionState?.status ?? effectiveSession?.status ?? null;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <SessionHeader
        task={task}
        session={effectiveSession}
        status={effectiveStatus}
        wsState={sessionState?.wsState ?? 'DISCONNECTED'}
        repository={repository}
        isStopping={stopMutation.isPending}
        isResuming={resumeMutation.isPending}
        isStartingSession={createSessionMutation.isPending}
        isMovingToReview={moveToReviewMutation.isPending}
        onStop={() => {
          if (selectedSessionId) stopMutation.mutate(selectedSessionId);
        }}
        onResume={() => {
          if (selectedSessionId) resumeMutation.mutate(selectedSessionId);
        }}
        onRetryNewSession={() => createSessionMutation.mutate()}
        onMoveToReview={() => moveToReviewMutation.mutate()}
      />

      {!selectedSessionId ? (
        <main className="flex flex-1 flex-col items-center justify-center p-6">
          <div className="w-full max-w-xl rounded-xl border border-zinc-800 bg-zinc-900/50 p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-zinc-100">
                No agent session yet for {task?.taskKey}
              </h2>
              <p className="text-xs text-zinc-400">
                Start a session to create an isolated Git worktree and launch the coding agent.
              </p>
            </div>

            {task?.description && (
              <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 text-xs text-zinc-300 whitespace-pre-wrap">
                {task.description}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <Button
                onClick={() => createSessionMutation.mutate()}
                disabled={createSessionMutation.isPending}
              >
                {createSessionMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                Start Agent Session
              </Button>
            </div>
          </div>
        </main>
      ) : (
        <main className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-12">
          <div className="flex min-h-0 flex-col border-b lg:border-b-0 lg:border-r border-zinc-800 lg:col-span-7">
            <ConversationPanel
              messages={sessionState?.messages ?? []}
              status={effectiveStatus}
              pendingPermissions={sessionState?.pendingPermissions ?? []}
              onSendMessage={handleSendMessage}
              onRetryMessage={handleRetryMessage}
              onResolvePermission={handleResolvePermission}
            />
          </div>

          <div className="flex min-h-0 flex-col lg:col-span-5 bg-zinc-950">
            <Tabs
              value={activeTab}
              onValueChange={(v) => setActiveTab(v as RightTab)}
              className="flex h-full min-h-0 flex-col"
            >
              <div className="border-b border-zinc-800 bg-zinc-900/40 px-3 py-2">
                <TabsList className="w-full justify-start overflow-x-auto">
                  <TabsTrigger value="activity" className="inline-flex items-center gap-1.5">
                    <Activity className="h-3.5 w-3.5" />
                    Activity
                    <Badge variant="secondary" className="px-1 py-0 text-[10px] font-mono">
                      {sessionState?.activities.length ?? 0}
                    </Badge>
                  </TabsTrigger>
                  <TabsTrigger value="terminal" className="inline-flex items-center gap-1.5">
                    <Terminal className="h-3.5 w-3.5" />
                    Terminal
                    {(sessionState?.terminalLines.length ?? 0) > 0 && (
                      <Badge variant="secondary" className="px-1 py-0 text-[10px] font-mono">
                        {sessionState?.terminalLines.length}
                      </Badge>
                    )}
                  </TabsTrigger>
                  <TabsTrigger value="diff" className="inline-flex items-center gap-1.5">
                    <FileDiff className="h-3.5 w-3.5" />
                    Diff
                  </TabsTrigger>
                  <TabsTrigger value="git" className="inline-flex items-center gap-1.5">
                    <FolderGit2 className="h-3.5 w-3.5" />
                    Git
                  </TabsTrigger>
                  <TabsTrigger value="info" className="inline-flex items-center gap-1.5">
                    <Info className="h-3.5 w-3.5" />
                    Session Info
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="activity" className="mt-0 flex-1 min-h-0">
                <ActivityPanel activities={sessionState?.activities ?? []} />
              </TabsContent>

              <TabsContent value="terminal" className="mt-0 flex-1 min-h-0">
                <TerminalPanel
                  lines={sessionState?.terminalLines ?? []}
                  onClearView={handleClearTerminal}
                />
              </TabsContent>

              <TabsContent value="diff" className="mt-0 flex-1 min-h-0">
                <DiffPanel
                  sessionId={selectedSessionId}
                  refreshTrigger={sessionState?.lastFileChangeAt ?? 0}
                />
              </TabsContent>

              <TabsContent value="git" className="mt-0 flex-1 min-h-0">
                <GitPanel
                  sessionId={selectedSessionId}
                  refreshTrigger={sessionState?.lastFileChangeAt ?? 0}
                />
              </TabsContent>

              <TabsContent value="info" className="mt-0 flex-1 min-h-0">
                <SessionInfoPanel
                  session={effectiveSession}
                  liveStatus={effectiveStatus}
                  sessions={sessions}
                  selectedSessionId={selectedSessionId}
                  onSelectSession={(id) => setSelectedSessionId(id)}
                />
              </TabsContent>
            </Tabs>
          </div>
        </main>
      )}
    </div>
  );
}
