import type { WorkState } from '@agy-web/shared';

export interface StatusDotProps {
  stopped: boolean;
  workState?: WorkState;
  unread: boolean;
  size?: 'sm' | 'md';
}

interface StatusDotMeta {
  className: string;
  ariaLabel: string;
  title: string;
  dataStatus?: string;
  dataUnread?: 'true';
}

const WORK_STATE_META: Record<WorkState, StatusDotMeta> = {
  waiting: {
    dataStatus: 'waiting',
    ariaLabel: 'Waiting for input',
    title: 'Waiting for your decision',
    className: 'bg-amber-400 animate-unread',
  },
  error: {
    dataStatus: 'error',
    ariaLabel: 'Error',
    title: 'Ended with error',
    className: 'bg-rose-500',
  },
  done: {
    dataStatus: 'done',
    ariaLabel: 'Done',
    title: 'Task finished',
    className: 'bg-sky-400',
  },
  working: {
    dataStatus: 'working',
    ariaLabel: 'Working',
    title: 'Agent working',
    className: 'bg-emerald-400 animate-working',
  },
  idle: {
    dataStatus: 'idle',
    ariaLabel: 'Ready',
    title: 'Ready',
    className: 'bg-emerald-500',
  },
};

const STOPPED_META: StatusDotMeta = {
  dataStatus: 'stopped',
  ariaLabel: 'Stopped',
  title: 'Session stopped',
  className: 'bg-zinc-500',
};

const UNREAD_META: StatusDotMeta = {
  dataUnread: 'true',
  ariaLabel: 'Unread activity',
  title: 'Unread activity',
  className: 'bg-amber-400 animate-unread',
};

const RUNNING_META: StatusDotMeta = {
  ariaLabel: 'Running',
  title: 'Running',
  className: 'bg-emerald-500',
};

function getStatusDotMeta(
  stopped: boolean,
  workState: WorkState | undefined,
  unread: boolean,
): StatusDotMeta {
  if (stopped) return STOPPED_META;
  if (workState !== undefined) return WORK_STATE_META[workState];
  if (unread) return UNREAD_META;
  return RUNNING_META;
}

export function StatusDot({ stopped, workState, unread, size = 'md' }: StatusDotProps) {
  const sizeClass = size === 'sm' ? 'h-1.5 w-1.5' : 'h-2 w-2';
  const meta = getStatusDotMeta(stopped, workState, unread);

  return (
    <span
      role="img"
      data-status={meta.dataStatus}
      data-unread={meta.dataUnread}
      aria-label={meta.ariaLabel}
      title={meta.title}
      className={`${sizeClass} shrink-0 rounded-full ${meta.className}`}
    />
  );
}
