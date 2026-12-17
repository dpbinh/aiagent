import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRightCircle,
  Bot,
  GitBranch,
  Loader2,
  Play,
  RefreshCw,
  Square,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type {
  RepositoryDto,
  SessionDetailDto,
  SessionStatus,
  TaskDto,
  TaskPriority,
  WsConnectionState,
} from '@/types/workspace';

interface SessionHeaderProps {
  task: TaskDto | undefined;
  session: SessionDetailDto | null;
  status: SessionStatus | null;
  wsState: WsConnectionState;
  repository: RepositoryDto | undefined;
  isStopping: boolean;
  isResuming: boolean;
  isStartingSession: boolean;
  isMovingToReview: boolean;
  onStop: () => void;
  onResume: () => void;
  onRetryNewSession: () => void;
  onMoveToReview: () => void;
}

const PRIORITY_BADGE: Record<TaskPriority, BadgeProps['variant']> = {
  URGENT: 'destructive',
  HIGH: 'warning',
  MEDIUM: 'info',
  LOW: 'secondary',
};

const SESSION_STATUS_BADGE: Record<SessionStatus, BadgeProps['variant']> = {
  CREATED: 'secondary',
  STARTING: 'info',
  RUNNING: 'success',
  WAITING_FOR_INPUT: 'warning',
  COMPLETED: 'default',
  FAILED: 'destructive',
  STOPPING: 'warning',
  STOPPED: 'secondary',
  DISCONNECTED: 'warning',
};

const ACTIVE_STATUSES = new Set<SessionStatus>(['STARTING', 'RUNNING', 'WAITING_FOR_INPUT']);
const RETRYABLE_STATUSES = new Set<SessionStatus>(['FAILED', 'STOPPED', 'COMPLETED']);

export function SessionHeader({
  task,
  session,
  status,
  wsState,
  repository,
  isStopping,
  isResuming,
  isStartingSession,
  isMovingToReview,
  onStop,
  onResume,
  onRetryNewSession,
  onMoveToReview,
}: SessionHeaderProps) {
  const effectiveStatus = status ?? session?.status ?? null;
  const canStop =
    Boolean(session) &&
    effectiveStatus !== null &&
    ACTIVE_STATUSES.has(effectiveStatus) &&
    session?.capabilities?.supportsCancel !== false;

  const canResume =
    Boolean(session) &&
    session?.capabilities?.supportsResume === true &&
    effectiveStatus === 'DISCONNECTED';

  const canRetryOrStart =
    Boolean(task) &&
    (!session || (effectiveStatus !== null && RETRYABLE_STATUSES.has(effectiveStatus)));

  const canMoveToReview = task?.status === 'IN_PROGRESS';

  return (
    <header className="border-b border-zinc-800 bg-zinc-950/95 px-5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <Link to="/">
            <Button variant="ghost" size="sm" className="gap-1.5 px-2">
              <ArrowLeft className="h-4 w-4" />
              Board
            </Button>
          </Link>

          <div className="h-5 w-px bg-zinc-800" />

          <div className="flex min-w-0 items-center gap-2">
            <Bot className="h-4 w-4 shrink-0 text-indigo-400" />
            <span className="font-mono text-xs font-medium text-zinc-400">
              {task?.taskKey ?? 'TASK'}
            </span>
            <h1 className="truncate text-sm font-semibold text-zinc-100 max-w-md">
              {task?.title ?? 'Loading task…'}
            </h1>
          </div>

          {task?.priority && (
            <Badge variant={PRIORITY_BADGE[task.priority]}>{task.priority}</Badge>
          )}
          {task?.status && <Badge variant="outline">{task.status.replace('_', ' ')}</Badge>}

          {effectiveStatus && (
            <Badge variant={SESSION_STATUS_BADGE[effectiveStatus]} className="gap-1.5">
              {ACTIVE_STATUSES.has(effectiveStatus) && (
                <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
              )}
              {effectiveStatus.replace(/_/g, ' ')}
            </Badge>
          )}

          {session?.provider && (
            <Badge variant="secondary" className="font-mono text-[10px]">
              {session.provider}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {session && (
            <span
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/80 px-2 py-1 text-[11px] text-zinc-400"
              title={`WebSocket: ${wsState}`}
            >
              {wsState === 'CONNECTED' ? (
                <Wifi className="h-3 w-3 text-emerald-400" />
              ) : wsState === 'CONNECTING' ? (
                <Loader2 className="h-3 w-3 animate-spin text-amber-400" />
              ) : (
                <WifiOff className="h-3 w-3 text-zinc-500" />
              )}
              <span>{wsState === 'CONNECTED' ? 'Live' : wsState.toLowerCase()}</span>
            </span>
          )}

          {canStop && (
            <Button
              variant="destructive"
              size="sm"
              onClick={onStop}
              disabled={isStopping}
            >
              {isStopping ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Square className="h-3.5 w-3.5" />
              )}
              Stop Session
            </Button>
          )}

          {canResume && (
            <Button
              variant="default"
              size="sm"
              onClick={onResume}
              disabled={isResuming}
            >
              {isResuming ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Resume / Reconnect
            </Button>
          )}

          {canRetryOrStart && (
            <Button
              variant="outline"
              size="sm"
              onClick={onRetryNewSession}
              disabled={isStartingSession}
            >
              {isStartingSession ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {session ? 'Retry / New Session' : 'Start Session'}
            </Button>
          )}

          {canMoveToReview && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onMoveToReview}
              disabled={isMovingToReview}
            >
              {isMovingToReview ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowRightCircle className="h-3.5 w-3.5 text-indigo-400" />
              )}
              Move to Review
            </Button>
          )}
        </div>
      </div>

      {(repository || session?.branchName) && (
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
          {repository && (
            <span className="inline-flex items-center gap-1.5">
              <span className="text-zinc-500">Repo:</span>
              <span className="font-medium text-zinc-300">{repository.name}</span>
            </span>
          )}
          {session?.branchName && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-zinc-300">
              <GitBranch className="h-3.5 w-3.5 text-zinc-500" />
              {session.branchName}
            </span>
          )}
        </div>
      )}
    </header>
  );
}
