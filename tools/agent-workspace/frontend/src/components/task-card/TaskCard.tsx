import type * as React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertCircle,
  Bot,
  Clock,
  GitBranch,
  Loader2,
  Pencil,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn, formatRelativeTime } from '@/lib/utils';
import type {
  RepositoryDto,
  SessionStatus,
  TaskDto,
  TaskPriority,
} from '@/types/workspace';

export const SESSION_STATUS_META: Record<
  SessionStatus,
  {
    label: string;
    variant: 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'info';
    dotClass: string;
  }
> = {
  CREATED: {
    label: 'Created',
    variant: 'secondary',
    dotClass: 'bg-zinc-400',
  },
  STARTING: {
    label: 'Starting',
    variant: 'info',
    dotClass: 'bg-sky-400 animate-pulse',
  },
  RUNNING: {
    label: 'Running',
    variant: 'default',
    dotClass: 'bg-indigo-400 animate-pulse',
  },
  WAITING_FOR_INPUT: {
    label: 'Waiting for Input',
    variant: 'warning',
    dotClass: 'bg-amber-400 animate-ping',
  },
  COMPLETED: {
    label: 'Completed',
    variant: 'success',
    dotClass: 'bg-emerald-400',
  },
  FAILED: {
    label: 'Failed',
    variant: 'destructive',
    dotClass: 'bg-red-400',
  },
  STOPPING: {
    label: 'Stopping',
    variant: 'secondary',
    dotClass: 'bg-zinc-400 animate-pulse',
  },
  STOPPED: {
    label: 'Stopped',
    variant: 'secondary',
    dotClass: 'bg-zinc-500',
  },
  DISCONNECTED: {
    label: 'Disconnected',
    variant: 'destructive',
    dotClass: 'bg-orange-400',
  },
};

const PRIORITY_META: Record<
  TaskPriority,
  { label: string; className: string }
> = {
  LOW: {
    label: 'Low',
    className: 'border-zinc-700/70 bg-zinc-800/70 text-zinc-400',
  },
  MEDIUM: {
    label: 'Medium',
    className: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  },
  HIGH: {
    label: 'High',
    className: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  URGENT: {
    label: 'Urgent',
    className: 'border-red-500/40 bg-red-500/15 text-red-300',
  },
};

export function formatProviderName(provider: string): string {
  const normalized = provider.trim().toUpperCase();
  if (normalized === 'ANTIGRAVITY') return 'Antigravity';
  if (normalized === 'MOCK') return 'Mock';
  return provider;
}

export interface TaskCardProps {
  task: TaskDto;
  repository?: RepositoryDto | null;
  isTransitioning?: boolean;
  isDragging?: boolean;
  onSelect?: (task: TaskDto) => void;
  onEdit?: (task: TaskDto) => void;
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement>;
}

export function TaskCard({
  task,
  repository,
  isTransitioning = false,
  isDragging = false,
  onSelect,
  onEdit,
  dragHandleProps,
}: TaskCardProps) {
  const session = task.activeSession;
  const sessionMeta = session ? SESSION_STATUS_META[session.status] : null;
  const needsAttention =
    Boolean(session?.needsAttention) || session?.status === 'WAITING_FOR_INPUT';
  const priorityMeta = PRIORITY_META[task.priority] ?? PRIORITY_META.MEDIUM;
  const branchLabel = session?.branchName || repository?.defaultBranch || null;
  const relativeActivity = formatRelativeTime(session?.lastActivityAt);

  return (
    <div
      data-testid={`task-card-${task.taskKey}`}
      role="button"
      tabIndex={0}
      onClick={() => onSelect?.(task)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect?.(task);
        }
      }}
      {...dragHandleProps}
      className={cn(
        'group relative flex flex-col gap-2.5 rounded-lg border bg-zinc-900/90 p-3 text-left transition-all cursor-pointer select-none',
        needsAttention
          ? 'border-amber-500/60 shadow-[0_0_0_1px_rgba(245,158,11,0.2)] hover:border-amber-400/80'
          : 'border-zinc-800/90 hover:border-zinc-700 hover:bg-zinc-900',
        isDragging && 'opacity-50 ring-2 ring-indigo-500/60',
        isTransitioning && 'opacity-80'
      )}
    >
      {/* Top row: task key, priority, attention indicator, edit button */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-mono text-[11px] font-semibold tracking-tight text-zinc-400">
            {task.taskKey}
          </span>
          <span
            className={cn(
              'inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium',
              priorityMeta.className
            )}
          >
            {priorityMeta.label}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {needsAttention && (
            <span
              data-testid="attention-indicator"
              title="Agent is waiting for user input or permission"
              className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300"
            >
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-400" />
              </span>
              Action Needed
            </span>
          )}

          {onEdit && (
            <button
              type="button"
              aria-label={`Edit ${task.taskKey}`}
              onClick={(e) => {
                e.stopPropagation();
                onEdit(task);
              }}
              className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-zinc-800 hover:text-zinc-200 group-hover:opacity-100 focus:opacity-100 cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Title */}
      <h3 className="text-sm font-medium leading-snug text-zinc-100 line-clamp-2">
        {task.title}
      </h3>

      {/* Labels */}
      {task.labels.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {task.labels.map((label) => (
            <Badge
              key={label}
              variant="outline"
              className="border-zinc-800 bg-zinc-950/70 px-1.5 py-0 text-[10px] text-zinc-400"
            >
              {label}
            </Badge>
          ))}
        </div>
      )}

      {/* Repository & Branch metadata */}
      {(repository || branchLabel) && (
        <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 min-w-0">
          <GitBranch className="h-3 w-3 shrink-0 text-zinc-500" />
          <span className="truncate font-mono">
            {repository ? repository.name : ''}
            {repository && branchLabel ? ' / ' : ''}
            {branchLabel ?? ''}
          </span>
        </div>
      )}

      {/* Session status row */}
      {(session || isTransitioning) && (
        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2">
          {isTransitioning ? (
            <Badge variant="info" className="gap-1.5">
              <Loader2 className="h-3 w-3 animate-spin" />
              Starting…
            </Badge>
          ) : (
            session &&
            sessionMeta && (
              <>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Badge variant="secondary" className="gap-1 px-1.5 py-0.5 text-[10px]">
                    <Bot className="h-3 w-3 text-indigo-400" />
                    {formatProviderName(session.provider)}
                  </Badge>
                  <Badge
                    variant={sessionMeta.variant}
                    data-testid="session-status-badge"
                    className="gap-1.5 px-1.5 py-0.5 text-[10px]"
                  >
                    {session.status === 'FAILED' ? (
                      <AlertCircle className="h-3 w-3" />
                    ) : (
                      <span
                        className={cn(
                          'inline-block h-1.5 w-1.5 rounded-full',
                          sessionMeta.dotClass
                        )}
                      />
                    )}
                    {sessionMeta.label}
                  </Badge>
                </div>

                {relativeActivity && (
                  <span
                    className="inline-flex items-center gap-1 text-[10px] text-zinc-500"
                    title={session.lastActivityAt ?? undefined}
                  >
                    <Clock className="h-2.5 w-2.5" />
                    {relativeActivity}
                  </span>
                )}
              </>
            )
          )}
        </div>
      )}
    </div>
  );
}

export function SortableTaskCard(props: Omit<TaskCardProps, 'isDragging' | 'dragHandleProps'>) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: props.task.id,
    data: {
      type: 'task',
      task: props.task,
    },
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style}>
      <TaskCard
        {...props}
        isDragging={isDragging}
        dragHandleProps={{ ...attributes, ...listeners }}
      />
    </div>
  );
}
