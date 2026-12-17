import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn, formatRelativeTime } from '@/lib/utils';
import { apiClient } from '@/services/api/client';

interface GitPanelProps {
  sessionId: string;
  refreshTrigger: number;
}

export function GitPanel({ sessionId, refreshTrigger }: GitPanelProps) {
  const gitQuery = useQuery({
    queryKey: ['session-git', sessionId],
    queryFn: () => apiClient.getGitInfo(sessionId),
    enabled: Boolean(sessionId),
  });

  useEffect(() => {
    if (refreshTrigger > 0) {
      void gitQuery.refetch();
    }
  }, [refreshTrigger]); // eslint-disable-line react-hooks/exhaustive-deps

  const info = gitQuery.data;

  return (
    <div className="flex h-full min-h-0 flex-col bg-zinc-950">
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/60 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <FolderGit2 className="h-3.5 w-3.5 text-zinc-400" />
          <span className="text-xs font-medium text-zinc-300">Git Worktree & Commits</span>
        </div>

        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={() => void gitQuery.refetch()}
          disabled={gitQuery.isFetching}
        >
          <RefreshCw className={cn('h-3 w-3', gitQuery.isFetching && 'animate-spin')} />
          Refresh
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {gitQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
            Inspecting Git worktree…
          </div>
        ) : gitQuery.isError ? (
          <div className="rounded-lg border border-red-500/30 bg-red-950/20 p-3 text-xs text-red-300">
            Failed to load Git status:{' '}
            {gitQuery.error instanceof Error ? gitQuery.error.message : 'Unknown error'}
          </div>
        ) : info ? (
          <>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-mono text-zinc-200">
                  <GitBranch className="h-3.5 w-3.5 text-indigo-400" />
                  <span>{info.branchName || '(detached HEAD)'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={info.dirty ? 'warning' : 'success'}>
                    {info.dirty ? 'Dirty' : 'Clean'}
                  </Badge>
                  <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">
                    <ArrowUp className="h-3 w-3 text-emerald-400" />
                    {info.ahead}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">
                    <ArrowDown className="h-3 w-3 text-amber-400" />
                    {info.behind}
                  </span>
                </div>
              </div>

              <div className="text-[11px] text-zinc-400">
                <span className="text-zinc-500">Worktree: </span>
                <span className="font-mono break-all text-zinc-300">{info.worktreePath}</span>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Recent Commits ({info.recentCommits.length})
              </h3>
              {info.recentCommits.length === 0 ? (
                <p className="text-xs text-zinc-500">No commits found.</p>
              ) : (
                <div className="divide-y divide-zinc-800/70 rounded-lg border border-zinc-800 bg-zinc-900/40">
                  {info.recentCommits.map((commit) => (
                    <div key={commit.hash} className="flex items-start gap-2.5 px-3 py-2.5">
                      <GitCommitHorizontal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-xs font-medium text-zinc-200 break-words">
                          {commit.message}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                          <span className="font-mono text-indigo-300">
                            {commit.hash.slice(0, 8)}
                          </span>
                          <span>{commit.author}</span>
                          {commit.timestamp && (
                            <span>{formatRelativeTime(commit.timestamp)}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
