import { AlertTriangle, Check, Cpu, History, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn, formatRelativeTime } from '@/lib/utils';
import type { SessionDetailDto, SessionStatus, SessionSummaryDto } from '@/types/workspace';

interface SessionInfoPanelProps {
  session: SessionDetailDto | null;
  liveStatus: SessionStatus | null;
  sessions: SessionSummaryDto[];
  selectedSessionId: string | null;
  onSelectSession: (sessionId: string) => void;
}

export function SessionInfoPanel({
  session,
  liveStatus,
  sessions,
  selectedSessionId,
  onSelectSession,
}: SessionInfoPanelProps) {
  const effectiveStatus = liveStatus ?? session?.status ?? null;
  const capabilities = session?.capabilities;

  const capabilityRows = capabilities
    ? [
        { label: 'Resume / Reconnect', enabled: capabilities.supportsResume },
        { label: 'Fork Session', enabled: capabilities.supportsFork },
        { label: 'Cancel / Stop', enabled: capabilities.supportsCancel },
        { label: 'Streaming Output', enabled: capabilities.supportsStreaming },
        { label: 'Interactive Permissions', enabled: capabilities.supportsPermissions },
      ]
    : [];

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4">
      {sessions.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <History className="h-3.5 w-3.5" />
            <span>Task Sessions ({sessions.length})</span>
          </div>
          <div className="space-y-1.5">
            {sessions.map((item) => {
              const isSelected = item.id === selectedSessionId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSession(item.id)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer',
                    isSelected
                      ? 'border-indigo-500/50 bg-indigo-500/15 text-zinc-100'
                      : 'border-zinc-800 bg-zinc-900/50 text-zinc-300 hover:bg-zinc-900'
                  )}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] truncate">
                        {item.id.slice(0, 12)}
                      </span>
                      <Badge variant="secondary" className="font-mono text-[10px]">
                        {item.provider}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-zinc-500">
                      Started {formatRelativeTime(item.startedAt) || '—'}
                    </p>
                  </div>
                  <Badge variant={isSelected ? 'default' : 'outline'} className="text-[10px]">
                    {item.status}
                  </Badge>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!session ? (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 text-xs text-zinc-400">
          No session selected.
        </div>
      ) : (
        <>
          {(session.errorCode || session.errorMessage) && (
            <div className="rounded-lg border border-red-500/35 bg-red-950/30 p-3.5 space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-red-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Error: {session.errorCode ?? 'SESSION_ERROR'}</span>
              </div>
              {session.errorMessage && (
                <p className="font-mono text-xs text-red-200/90 break-words whitespace-pre-wrap">
                  {session.errorMessage}
                </p>
              )}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <Cpu className="h-3.5 w-3.5" />
              <span>Session Metadata</span>
            </div>

            <dl className="grid grid-cols-1 gap-2 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3.5 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">Session ID</dt>
                <dd className="font-mono text-zinc-200 break-all text-right">{session.id}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">External ACP ID</dt>
                <dd className="font-mono text-zinc-200 break-all text-right">
                  {session.externalSessionId ?? '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">Status</dt>
                <dd className="font-mono text-zinc-200">{effectiveStatus ?? '—'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">Provider</dt>
                <dd className="font-mono text-zinc-200">{session.provider}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">Process PID</dt>
                <dd className="font-mono text-zinc-200">
                  {session.processId !== null ? session.processId : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">Branch</dt>
                <dd className="font-mono text-zinc-200 break-all text-right">
                  {session.branchName ?? '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">Worktree</dt>
                <dd className="font-mono text-zinc-200 break-all text-right">
                  {session.workspacePath ?? '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">Started</dt>
                <dd className="text-zinc-300">
                  {session.startedAt ? formatRelativeTime(session.startedAt) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">Last Activity</dt>
                <dd className="text-zinc-300">
                  {session.lastActivityAt ? formatRelativeTime(session.lastActivityAt) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-zinc-500">Ended</dt>
                <dd className="text-zinc-300">
                  {session.endedAt ? formatRelativeTime(session.endedAt) : '—'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Agent Capabilities
            </h3>
            {capabilityRows.length === 0 ? (
              <p className="text-xs text-zinc-500">No capability metadata reported yet.</p>
            ) : (
              <div className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900/40">
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-zinc-800/70">
                    {capabilityRows.map((row) => (
                      <tr key={row.label}>
                        <td className="px-3 py-2 text-zinc-300">{row.label}</td>
                        <td className="px-3 py-2 text-right">
                          {row.enabled ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <Check className="h-3.5 w-3.5" />
                              Supported
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-zinc-500">
                              <X className="h-3.5 w-3.5" />
                              Unsupported
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
