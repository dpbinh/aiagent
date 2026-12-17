import { useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  MessageSquare,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
  XCircle,
  WifiOff,
} from 'lucide-react';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import type { EventEnvelope, EventType } from '@/types/workspace';

interface ActivityPanelProps {
  activities: EventEnvelope[];
}

function getEventMeta(eventType: EventType): {
  icon: React.ComponentType<{ className?: string }>;
  variant: BadgeProps['variant'];
  label: string;
} {
  switch (eventType) {
    case 'SESSION_STARTED':
      return { icon: Play, variant: 'success', label: 'Session Started' };
    case 'SESSION_STATUS_CHANGED':
      return { icon: Activity, variant: 'info', label: 'Status Changed' };
    case 'USER_MESSAGE':
      return { icon: MessageSquare, variant: 'default', label: 'User Message' };
    case 'AGENT_MESSAGE':
      return { icon: Bot, variant: 'default', label: 'Agent Message' };
    case 'AGENT_THOUGHT_OR_PROGRESS':
      return { icon: Sparkles, variant: 'secondary', label: 'Progress' };
    case 'TOOL_ACTIVITY':
      return { icon: Wrench, variant: 'info', label: 'Tool Activity' };
    case 'PERMISSION_REQUESTED':
      return { icon: ShieldAlert, variant: 'warning', label: 'Permission Requested' };
    case 'PERMISSION_RESOLVED':
      return { icon: ShieldCheck, variant: 'success', label: 'Permission Resolved' };
    case 'FILE_CHANGED':
      return { icon: FileCode2, variant: 'info', label: 'File Changed' };
    case 'COMMAND_OUTPUT':
      return { icon: Terminal, variant: 'secondary', label: 'Command Output' };
    case 'SESSION_COMPLETED':
      return { icon: CheckCircle2, variant: 'success', label: 'Completed' };
    case 'SESSION_FAILED':
      return { icon: XCircle, variant: 'destructive', label: 'Failed' };
    case 'SESSION_DISCONNECTED':
      return { icon: WifiOff, variant: 'warning', label: 'Disconnected' };
    default:
      return { icon: Activity, variant: 'secondary', label: eventType };
  }
}

function summarizeEvent(ev: EventEnvelope): string {
  const p = ev.payload ?? {};
  switch (ev.eventType) {
    case 'SESSION_STARTED':
      return typeof p.branchName === 'string'
        ? `Started on branch ${p.branchName}`
        : 'Agent session started';
    case 'SESSION_STATUS_CHANGED':
      return p.previousStatus && p.status
        ? `${String(p.previousStatus)} → ${String(p.status)}`
        : `Status: ${String(p.status ?? 'unknown')}`;
    case 'USER_MESSAGE':
    case 'AGENT_MESSAGE': {
      const text = typeof p.text === 'string' ? p.text : '';
      return text.length > 140 ? `${text.slice(0, 140)}…` : text || '(empty message)';
    }
    case 'AGENT_THOUGHT_OR_PROGRESS': {
      const msg =
        typeof p.message === 'string'
          ? p.message
          : typeof p.text === 'string'
            ? p.text
            : typeof p.title === 'string'
              ? p.title
              : typeof p.kind === 'string'
                ? `Update: ${p.kind}`
                : 'Agent progress update';
      return msg.length > 140 ? `${msg.slice(0, 140)}…` : msg;
    }
    case 'TOOL_ACTIVITY': {
      const name = typeof p.toolName === 'string' ? p.toolName : typeof p.title === 'string' ? p.title : 'tool';
      const st = typeof p.status === 'string' ? ` (${p.status})` : '';
      return `${name}${st}`;
    }
    case 'PERMISSION_REQUESTED':
      return typeof p.title === 'string' ? p.title : 'Approval requested';
    case 'PERMISSION_RESOLVED':
      return `${String(p.status ?? p.decision ?? 'Resolved')} (${String(p.requestId ?? '')})`;
    case 'FILE_CHANGED':
      return typeof p.path === 'string' ? p.path : 'Workspace file modified';
    case 'COMMAND_OUTPUT': {
      const line = typeof p.line === 'string' ? p.line : '';
      const stream = typeof p.stream === 'string' ? `[${p.stream}] ` : '';
      const combined = `${stream}${line}`;
      return combined.length > 140 ? `${combined.slice(0, 140)}…` : combined;
    }
    case 'SESSION_COMPLETED':
      return 'Agent session finished cleanly';
    case 'SESSION_FAILED':
      return typeof p.errorMessage === 'string'
        ? p.errorMessage
        : `Session failed (${String(p.errorCode ?? 'ERROR')})`;
    case 'SESSION_DISCONNECTED':
      return 'Agent process disconnected';
    default:
      return ev.eventType;
  }
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function ActivityPanel({ activities }: ActivityPanelProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const toggleExpand = (eventId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(eventId)) {
        next.delete(eventId);
      } else {
        next.add(eventId);
      }
      return next;
    });
  };

  if (activities.length === 0) {
    return (
      <div className="flex h-full min-h-[200px] flex-col items-center justify-center p-6 text-center text-zinc-500">
        <Activity className="h-7 w-7 mb-2 text-zinc-700" />
        <p className="text-sm font-medium text-zinc-400">No activity events yet</p>
        <p className="mt-1 text-xs text-zinc-500">
          Normalized session events will appear here chronologically with sequence numbers.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto divide-y divide-zinc-800/70">
      {activities.map((ev) => {
        const meta = getEventMeta(ev.eventType);
        const Icon = meta.icon;
        const expanded = expandedIds.has(ev.eventId);

        return (
          <div key={ev.eventId} className="px-3.5 py-2.5 hover:bg-zinc-900/40">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-2.5">
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={meta.variant} className="text-[10px]">
                      {meta.label}
                    </Badge>
                    <span className="font-mono text-[10px] text-zinc-500">
                      #{ev.sequence}
                    </span>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {formatTime(ev.occurredAt)}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-300 break-words">
                    {summarizeEvent(ev)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => toggleExpand(ev.eventId)}
                className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
                aria-expanded={expanded}
              >
                {expanded ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
                JSON
              </button>
            </div>

            {expanded && (
              <pre className="mt-2 overflow-x-auto rounded-md border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] leading-relaxed text-zinc-300">
                {JSON.stringify(ev, null, 2)}
              </pre>
            )}
          </div>
        );
      })}
    </div>
  );
}
