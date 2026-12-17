import * as React from 'react';
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { AlertTriangle, Play, Square, Zap } from 'lucide-react';
import { toast } from 'sonner';
import {
  formatProviderName,
  SortableTaskCard,
  TaskCard,
} from '@/components/task-card/TaskCard';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn, generateUuid } from '@/lib/utils';
import {
  TASK_STATUS_COLUMNS,
  type BoardColumnDto,
  type RepositoryDto,
  type SessionAction,
  type TaskDto,
  type TaskStatus,
  type TransitionTaskRequest,
} from '@/types/workspace';

export type PendingTransitionModal =
  | {
      kind: 'START_SESSION';
      task: TaskDto;
      targetStatus: TaskStatus;
    }
  | {
      kind: 'LEAVE_IN_PROGRESS';
      task: TaskDto;
      targetStatus: TaskStatus;
    };

export function isSessionActiveForLeavePrompt(task: TaskDto): boolean {
  const status = task.activeSession?.status;
  return (
    status === 'RUNNING' ||
    status === 'WAITING_FOR_INPUT' ||
    status === 'STARTING'
  );
}

export function resolveTransitionPrompt(
  task: TaskDto,
  targetStatus: TaskStatus,
  autoStartOnInProgress: boolean
): PendingTransitionModal | null {
  if (task.status === targetStatus) return null;

  if (targetStatus === 'IN_PROGRESS' && !autoStartOnInProgress) {
    return {
      kind: 'START_SESSION',
      task,
      targetStatus,
    };
  }

  if (
    task.status === 'IN_PROGRESS' &&
    targetStatus !== 'IN_PROGRESS' &&
    isSessionActiveForLeavePrompt(task)
  ) {
    return {
      kind: 'LEAVE_IN_PROGRESS',
      task,
      targetStatus,
    };
  }

  return null;
}

const COLUMN_ACCENT: Record<TaskStatus, string> = {
  BACKLOG: 'bg-zinc-500',
  TODO: 'bg-sky-400',
  IN_PROGRESS: 'bg-indigo-400',
  REVIEW: 'bg-amber-400',
  DONE: 'bg-emerald-400',
};

interface KanbanColumnProps {
  status: TaskStatus;
  label: string;
  tasks: TaskDto[];
  repositoriesById: Map<string, RepositoryDto>;
  transitioningTaskIds: Set<string>;
  onSelectTask: (task: TaskDto) => void;
  onEditTask: (task: TaskDto) => void;
}

function KanbanColumn({
  status,
  label,
  tasks,
  repositoriesById,
  transitioningTaskIds,
  onSelectTask,
  onEditTask,
}: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: `column:${status}`,
    data: {
      type: 'column',
      status,
    },
  });

  return (
    <section
      data-testid={`kanban-column-${status}`}
      aria-label={label}
      className={cn(
        'flex h-full min-w-[272px] flex-1 flex-col rounded-xl border bg-zinc-950/80 transition-colors',
        isOver
          ? 'border-indigo-500/70 bg-indigo-950/15'
          : 'border-zinc-800/80'
      )}
    >
      <header className="flex items-center justify-between border-b border-zinc-800/80 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span
            className={cn('h-2 w-2 rounded-full', COLUMN_ACCENT[status])}
            aria-hidden="true"
          />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            {label}
          </h2>
        </div>
        <span className="rounded-full bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-400 border border-zinc-800">
          {tasks.length}
        </span>
      </header>

      <ScrollArea
        ref={setNodeRef}
        className="flex-1 p-2.5"
      >
        <SortableContext
          items={tasks.map((t) => t.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="flex min-h-[120px] flex-col gap-2.5">
            {tasks.length === 0 ? (
              <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-zinc-800/80 p-6 text-center text-xs text-zinc-500">
                Drop task here
              </div>
            ) : (
              tasks.map((task) => (
                <SortableTaskCard
                  key={task.id}
                  task={task}
                  repository={
                    task.repositoryId
                      ? repositoriesById.get(task.repositoryId) ?? null
                      : null
                  }
                  isTransitioning={transitioningTaskIds.has(task.id)}
                  onSelect={onSelectTask}
                  onEdit={onEditTask}
                />
              ))
            )}
          </div>
        </SortableContext>
      </ScrollArea>
    </section>
  );
}

export interface KanbanBoardProps {
  columns: BoardColumnDto[];
  repositories: RepositoryDto[];
  autoStartOnInProgress: boolean;
  defaultProvider?: string;
  onSelectTask: (task: TaskDto) => void;
  onEditTask: (task: TaskDto) => void;
  onTransitionTask: (
    taskId: string,
    payload: TransitionTaskRequest
  ) => Promise<unknown>;
  /**
   * Optional imperative ref allowing tests or keyboard shortcuts to invoke a
   * column transition through the exact same confirmation + idempotency flow.
   */
  transitionHandlerRef?: React.MutableRefObject<
    ((taskId: string, targetStatus: TaskStatus) => void) | null
  >;
}

export function KanbanBoard({
  columns,
  repositories,
  autoStartOnInProgress,
  defaultProvider = 'ANTIGRAVITY',
  onSelectTask,
  onEditTask,
  onTransitionTask,
  transitionHandlerRef,
}: KanbanBoardProps) {
  const [activeTask, setActiveTask] = React.useState<TaskDto | null>(null);
  const [pendingModal, setPendingModal] =
    React.useState<PendingTransitionModal | null>(null);
  const [transitioningTaskIds, setTransitioningTaskIds] = React.useState<
    Set<string>
  >(() => new Set());

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 6,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const repositoriesById = React.useMemo(
    () => new Map(repositories.map((repo) => [repo.id, repo])),
    [repositories]
  );

  const tasksById = React.useMemo(() => {
    const map = new Map<string, TaskDto>();
    for (const col of columns) {
      for (const task of col.tasks) {
        map.set(task.id, task);
      }
    }
    return map;
  }, [columns]);

  const columnsByStatus = React.useMemo(() => {
    const map = new Map<TaskStatus, TaskDto[]>();
    for (const def of TASK_STATUS_COLUMNS) {
      map.set(def.status, []);
    }
    for (const col of columns) {
      map.set(col.status, col.tasks);
    }
    return map;
  }, [columns]);

  const executeTransition = React.useCallback(
    async (
      task: TaskDto,
      targetStatus: TaskStatus,
      options?: {
        sessionAction?: SessionAction;
        startSession?: boolean;
        existingIdempotencyKey?: string;
      }
    ) => {
      const idempotencyKey = options?.existingIdempotencyKey ?? generateUuid();
      setTransitioningTaskIds((prev) => {
        const next = new Set(prev);
        next.add(task.id);
        return next;
      });

      try {
        await onTransitionTask(task.id, {
          targetStatus,
          sessionAction: options?.sessionAction,
          ...(options?.startSession !== undefined
            ? { startSession: options.startSession }
            : {}),
          idempotencyKey,
        });
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Failed to transition task status.';
        toast.error(`Could not move ${task.taskKey}`, {
          description: message,
          action: {
            label: 'Retry',
            onClick: () => {
              void executeTransition(task, targetStatus, {
                ...options,
                existingIdempotencyKey: idempotencyKey,
              });
            },
          },
        });
      } finally {
        setTransitioningTaskIds((prev) => {
          const next = new Set(prev);
          next.delete(task.id);
          return next;
        });
      }
    },
    [onTransitionTask]
  );

  const requestColumnTransition = React.useCallback(
    (taskId: string, targetStatus: TaskStatus) => {
      const task = tasksById.get(taskId);
      if (!task || task.status === targetStatus) return;

      const modal = resolveTransitionPrompt(
        task,
        targetStatus,
        autoStartOnInProgress
      );
      if (modal) {
        setPendingModal(modal);
        return;
      }

      void executeTransition(task, targetStatus);
    },
    [tasksById, autoStartOnInProgress, executeTransition]
  );

  React.useEffect(() => {
    if (transitionHandlerRef) {
      transitionHandlerRef.current = requestColumnTransition;
    }
    return () => {
      if (transitionHandlerRef) {
        transitionHandlerRef.current = null;
      }
    };
  }, [transitionHandlerRef, requestColumnTransition]);

  const handleDragStart = (event: DragStartEvent) => {
    const task = tasksById.get(String(event.active.id)) ?? null;
    setActiveTask(task);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveTask(null);
    const { active, over } = event;
    if (!over) return;

    const draggedTaskId = String(active.id);
    const overId = String(over.id);

    let targetStatus: TaskStatus | null = null;
    if (overId.startsWith('column:')) {
      targetStatus = overId.slice('column:'.length) as TaskStatus;
    } else {
      const overTask = tasksById.get(overId);
      if (overTask) {
        targetStatus = overTask.status;
      }
    }

    if (!targetStatus) return;
    requestColumnTransition(draggedTaskId, targetStatus);
  };

  const providerDisplay = formatProviderName(defaultProvider);

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="flex h-full gap-3.5 overflow-x-auto pb-2">
          {TASK_STATUS_COLUMNS.map(({ status, label }) => (
            <KanbanColumn
              key={status}
              status={status}
              label={label}
              tasks={columnsByStatus.get(status) ?? []}
              repositoriesById={repositoriesById}
              transitioningTaskIds={transitioningTaskIds}
              onSelectTask={onSelectTask}
              onEditTask={onEditTask}
            />
          ))}
        </div>

        <DragOverlay>
          {activeTask ? (
            <div className="w-[272px] rotate-1 shadow-2xl">
              <TaskCard
                task={activeTask}
                repository={
                  activeTask.repositoryId
                    ? repositoriesById.get(activeTask.repositoryId) ?? null
                    : null
                }
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {/* Confirmation Modal: Todo -> In Progress */}
      <Dialog
        open={pendingModal?.kind === 'START_SESSION'}
        onOpenChange={(open) => {
          if (!open) setPendingModal(null);
        }}
      >
        <DialogContent onClose={() => setPendingModal(null)}>
          <DialogHeader>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
                <Zap className="h-4 w-4" />
              </div>
              <DialogTitle>
                Start {providerDisplay} session in a new Git worktree?
              </DialogTitle>
            </div>
            <DialogDescription className="pt-1">
              Moving{' '}
              <span className="font-mono font-medium text-zinc-200">
                {pendingModal?.task.taskKey}
              </span>{' '}
              to <span className="font-medium text-zinc-200">In Progress</span>{' '}
              will create an isolated Git worktree and launch a {providerDisplay}{' '}
              agent session.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingModal(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!pendingModal) return;
                const { task, targetStatus } = pendingModal;
                setPendingModal(null);
                void executeTransition(task, targetStatus, { startSession: true });
              }}
            >
              <Play className="h-3.5 w-3.5" />
              Start Session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation Modal: In Progress -> Other while session active */}
      <Dialog
        open={pendingModal?.kind === 'LEAVE_IN_PROGRESS'}
        onOpenChange={(open) => {
          if (!open) setPendingModal(null);
        }}
      >
        <DialogContent onClose={() => setPendingModal(null)}>
          <DialogHeader>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <DialogTitle>Active agent session is still running</DialogTitle>
            </div>
            <DialogDescription className="pt-1">
              <span className="font-mono font-medium text-zinc-200">
                {pendingModal?.task.taskKey}
              </span>{' '}
              currently has an active{' '}
              <span className="font-medium text-zinc-200">
                {pendingModal?.task.activeSession?.status.replaceAll('_', ' ')}
              </span>{' '}
              session. Choose how to handle it before moving to{' '}
              <span className="font-medium text-zinc-200">
                {TASK_STATUS_COLUMNS.find(
                  (c) => c.status === pendingModal?.targetStatus
                )?.label ?? pendingModal?.targetStatus}
              </span>
              .
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPendingModal(null)}>
              Cancel Drag
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                if (!pendingModal) return;
                const { task, targetStatus } = pendingModal;
                setPendingModal(null);
                void executeTransition(task, targetStatus, {
                  sessionAction: 'KEEP_RUNNING',
                });
              }}
            >
              Keep Running
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (!pendingModal) return;
                const { task, targetStatus } = pendingModal;
                setPendingModal(null);
                void executeTransition(task, targetStatus, {
                  sessionAction: 'STOP',
                });
              }}
            >
              <Square className="h-3.5 w-3.5" />
              Stop Session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
