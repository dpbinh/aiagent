import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bot,
  FolderGit2,
  Loader2,
  Plus,
  RefreshCw,
  Settings,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { CreateEditTaskDialog } from '@/components/kanban/CreateEditTaskDialog';
import { KanbanBoard } from '@/components/kanban/KanbanBoard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import {
  useBoardQuery,
  useCreateTaskMutation,
  useRepositoriesQuery,
  useSettingsQuery,
  useTransitionTaskMutation,
  useUpdateTaskMutation,
  useWorkspaceEvents,
  useWorkspaceRealtimeStore,
} from '@/features/tasks/useBoardStore';
import { cn } from '@/lib/utils';
import type {
  BoardColumnDto,
  TaskDto,
  WsConnectionState,
} from '@/types/workspace';

function WsStatusPill({ state }: { state: WsConnectionState }) {
  const config: Record<
    WsConnectionState,
    { label: string; dot: string; variant: 'success' | 'warning' | 'destructive' }
  > = {
    CONNECTED: {
      label: 'Live',
      dot: 'bg-emerald-400',
      variant: 'success',
    },
    CONNECTING: {
      label: 'Reconnecting…',
      dot: 'bg-amber-400 animate-pulse',
      variant: 'warning',
    },
    DISCONNECTED: {
      label: 'Disconnected',
      dot: 'bg-red-400',
      variant: 'destructive',
    },
  };

  const current = config[state];
  return (
    <Badge
      variant={current.variant}
      data-testid="ws-status-pill"
      className="gap-1.5 px-2.5 py-1 text-xs"
    >
      {state === 'DISCONNECTED' ? (
        <WifiOff className="h-3 w-3" />
      ) : (
        <Wifi className="h-3 w-3" />
      )}
      <span className={cn('h-1.5 w-1.5 rounded-full', current.dot)} />
      {current.label}
    </Badge>
  );
}

export function BoardPage() {
  const navigate = useNavigate();
  const wsState = useWorkspaceRealtimeStore((s) => s.wsState);
  const selectedRepositoryId = useWorkspaceRealtimeStore(
    (s) => s.selectedRepositoryId
  );
  const setSelectedRepositoryId = useWorkspaceRealtimeStore(
    (s) => s.setSelectedRepositoryId
  );

  useWorkspaceEvents('default', 'default');

  const boardQuery = useBoardQuery('default');
  const repositoriesQuery = useRepositoriesQuery();
  const settingsQuery = useSettingsQuery();

  const createTaskMutation = useCreateTaskMutation('default');
  const updateTaskMutation = useUpdateTaskMutation('default');
  const transitionTaskMutation = useTransitionTaskMutation('default');

  const [taskDialogOpen, setTaskDialogOpen] = React.useState(false);
  const [editingTask, setEditingTask] = React.useState<TaskDto | null>(null);

  const repositories = repositoriesQuery.data ?? [];
  const settings = settingsQuery.data;

  const filteredColumns: BoardColumnDto[] = React.useMemo(() => {
    const columns = boardQuery.data?.columns ?? [];
    if (selectedRepositoryId === 'ALL') return columns;
    return columns.map((col) => ({
      ...col,
      tasks: col.tasks.filter((t) => t.repositoryId === selectedRepositoryId),
    }));
  }, [boardQuery.data?.columns, selectedRepositoryId]);

  const handleOpenCreate = () => {
    setEditingTask(null);
    setTaskDialogOpen(true);
  };

  const handleOpenEdit = (task: TaskDto) => {
    setEditingTask(task);
    setTaskDialogOpen(true);
  };

  return (
    <div className="flex h-screen flex-col bg-zinc-950 text-zinc-100">
      {/* Top Control Plane Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-zinc-800/90 bg-zinc-950/95 px-5 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/15 text-indigo-400">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-zinc-100">
              AI Agent Workspace
            </h1>
            <p className="text-[11px] text-zinc-400">
              Kanban Control Plane · Default Workspace
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Repository Filter */}
          <div className="flex items-center gap-1.5">
            <FolderGit2 className="h-4 w-4 text-zinc-500" />
            <Select
              aria-label="Filter by repository"
              value={selectedRepositoryId}
              onChange={(e) => setSelectedRepositoryId(e.target.value)}
              className="h-8 w-48 text-xs"
            >
              <option value="ALL">All Repositories</option>
              {repositories.map((repo) => (
                <option key={repo.id} value={repo.id}>
                  {repo.name}
                </option>
              ))}
            </Select>
          </div>

          <WsStatusPill state={wsState} />

          <Button
            variant="ghost"
            size="icon"
            title="Refresh board"
            aria-label="Refresh board"
            onClick={() => void boardQuery.refetch()}
            disabled={boardQuery.isFetching}
          >
            <RefreshCw
              className={cn('h-4 w-4', boardQuery.isFetching && 'animate-spin')}
            />
          </Button>

          <Link to="/settings">
            <Button variant="outline" size="sm">
              <Settings className="h-3.5 w-3.5" />
              Settings
            </Button>
          </Link>

          <Button size="sm" onClick={handleOpenCreate}>
            <Plus className="h-3.5 w-3.5" />
            New Task
          </Button>
        </div>
      </header>

      {/* Main Board Area */}
      <main className="flex-1 overflow-hidden p-4">
        {boardQuery.isLoading ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            Loading workspace board…
          </div>
        ) : boardQuery.isError ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-red-300">
              Failed to load board:{' '}
              {boardQuery.error instanceof Error
                ? boardQuery.error.message
                : 'Unknown error'}
            </p>
            <Button variant="outline" size="sm" onClick={() => void boardQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <KanbanBoard
            columns={filteredColumns}
            repositories={repositories}
            autoStartOnInProgress={settings?.autoStartOnInProgress ?? false}
            defaultProvider={settings?.defaultProvider ?? 'ANTIGRAVITY'}
            onSelectTask={(task) => navigate(`/tasks/${task.id}`)}
            onEditTask={handleOpenEdit}
            onTransitionTask={async (taskId, payload) => {
              const res = await transitionTaskMutation.mutateAsync({
                taskId,
                payload,
              });
              if (res.sessionId && payload.targetStatus === 'IN_PROGRESS') {
                toast.success(`Started session for ${res.task.taskKey}`, {
                  description: 'Isolated Git worktree and agent session ready.',
                });
              }
              return res;
            }}
          />
        )}
      </main>

      <CreateEditTaskDialog
        open={taskDialogOpen}
        onOpenChange={setTaskDialogOpen}
        task={editingTask}
        repositories={repositories}
        defaultRepositoryId={settings?.defaultRepositoryId}
        isSubmitting={
          createTaskMutation.isPending || updateTaskMutation.isPending
        }
        onCreate={async (payload) => {
          const created = await createTaskMutation.mutateAsync(payload);
          toast.success(`Created ${created.taskKey}`);
        }}
        onUpdate={async (taskId, payload) => {
          const updated = await updateTaskMutation.mutateAsync({
            taskId,
            payload,
          });
          toast.success(`Updated ${updated.taskKey}`);
        }}
      />
    </div>
  );
}
