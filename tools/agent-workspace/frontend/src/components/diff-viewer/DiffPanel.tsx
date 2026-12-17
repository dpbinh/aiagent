import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileCode2, FileDiff, Loader2, RefreshCw } from 'lucide-react';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { apiClient } from '@/services/api/client';
import type { FileChangeStatus } from '@/types/workspace';

interface DiffPanelProps {
  sessionId: string;
  refreshTrigger: number;
}

const FILE_STATUS_BADGE: Record<
  FileChangeStatus,
  { code: string; variant: BadgeProps['variant'] }
> = {
  ADDED: { code: 'A', variant: 'success' },
  MODIFIED: { code: 'M', variant: 'warning' },
  DELETED: { code: 'D', variant: 'destructive' },
  RENAMED: { code: 'R', variant: 'info' },
};

export function DiffPanel({ sessionId, refreshTrigger }: DiffPanelProps) {
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  const filesQuery = useQuery({
    queryKey: ['session-files', sessionId],
    queryFn: () => apiClient.getChangedFiles(sessionId),
    enabled: Boolean(sessionId),
  });

  useEffect(() => {
    if (refreshTrigger > 0) {
      void filesQuery.refetch();
    }
  }, [refreshTrigger]); // eslint-disable-line react-hooks/exhaustive-deps

  const files = filesQuery.data ?? [];

  useEffect(() => {
    if (files.length === 0) {
      setSelectedPath(null);
      return;
    }
    if (!selectedPath || !files.some((f) => f.path === selectedPath)) {
      setSelectedPath(files[0].path);
    }
  }, [files, selectedPath]);

  const diffQuery = useQuery({
    queryKey: ['session-diff', sessionId, selectedPath],
    queryFn: () => apiClient.getDiff(sessionId, selectedPath!),
    enabled: Boolean(sessionId && selectedPath),
  });

  useEffect(() => {
    if (refreshTrigger > 0 && selectedPath) {
      void diffQuery.refetch();
    }
  }, [refreshTrigger]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleRefresh = () => {
    void filesQuery.refetch();
    if (selectedPath) {
      void diffQuery.refetch();
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-zinc-950">
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/60 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <FileDiff className="h-3.5 w-3.5 text-zinc-400" />
          <span className="text-xs font-medium text-zinc-300">Changed Files</span>
          <Badge variant="secondary" className="font-mono text-[10px]">
            {files.length}
          </Badge>
        </div>

        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={handleRefresh}
          disabled={filesQuery.isFetching || diffQuery.isFetching}
        >
          <RefreshCw
            className={cn(
              'h-3 w-3',
              (filesQuery.isFetching || diffQuery.isFetching) && 'animate-spin'
            )}
          />
          Refresh
        </Button>
      </div>

      {filesQuery.isLoading ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-xs text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
          Loading changed files…
        </div>
      ) : filesQuery.isError ? (
        <div className="p-4 text-xs text-red-400">
          Failed to load changed files:{' '}
          {filesQuery.error instanceof Error ? filesQuery.error.message : 'Unknown error'}
        </div>
      ) : files.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-zinc-500">
          <FileCode2 className="h-7 w-7 mb-2 text-zinc-700" />
          <p className="text-sm font-medium text-zinc-400">No modified files</p>
          <p className="mt-1 text-xs text-zinc-500">
            Changes made inside the session worktree will appear here.
          </p>
        </div>
      ) : (
        <div className="grid flex-1 min-h-0 grid-cols-1 md:grid-cols-12">
          <div className="border-b md:border-b-0 md:border-r border-zinc-800 md:col-span-4 overflow-y-auto">
            <ul className="divide-y divide-zinc-800/60">
              {files.map((file) => {
                const badge = FILE_STATUS_BADGE[file.status] ?? {
                  code: '?',
                  variant: 'secondary' as const,
                };
                const isSelected = file.path === selectedPath;

                return (
                  <li key={file.path}>
                    <button
                      type="button"
                      onClick={() => setSelectedPath(file.path)}
                      className={cn(
                        'flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors cursor-pointer',
                        isSelected
                          ? 'bg-indigo-500/15 text-zinc-100'
                          : 'text-zinc-300 hover:bg-zinc-900/70'
                      )}
                    >
                      <Badge
                        variant={badge.variant}
                        className="w-5 justify-center px-1 font-mono text-[10px]"
                      >
                        {badge.code}
                      </Badge>
                      <span className="truncate font-mono text-[11px]" title={file.path}>
                        {file.path}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="md:col-span-8 flex min-h-0 flex-col overflow-hidden bg-[#0b0b0e]">
            {selectedPath && (
              <div className="border-b border-zinc-800/80 bg-zinc-900/40 px-3 py-1.5 font-mono text-[11px] text-zinc-400 truncate">
                {selectedPath}
              </div>
            )}
            <div className="flex-1 overflow-auto p-2 font-mono text-xs leading-relaxed">
              {diffQuery.isLoading ? (
                <div className="flex items-center gap-2 p-3 text-zinc-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                  Loading diff…
                </div>
              ) : diffQuery.isError ? (
                <div className="p-3 text-red-400">
                  Failed to load diff:{' '}
                  {diffQuery.error instanceof Error ? diffQuery.error.message : 'Unknown error'}
                </div>
              ) : diffQuery.data?.binary ? (
                <div className="p-3 text-zinc-400">Binary file — diff preview unavailable.</div>
              ) : !diffQuery.data?.diff ? (
                <div className="p-3 text-zinc-500">No diff content available.</div>
              ) : (
                <div>
                  {diffQuery.data.diff.split('\n').map((line, idx) => {
                    const isHeader =
                      line.startsWith('diff --git') ||
                      line.startsWith('---') ||
                      line.startsWith('+++') ||
                      line.startsWith('index ');
                    const isHunk = line.startsWith('@@');
                    const isAdd = line.startsWith('+') && !line.startsWith('+++');
                    const isDel = line.startsWith('-') && !line.startsWith('---');

                    return (
                      <div
                        key={idx}
                        className={cn(
                          'whitespace-pre px-2 py-0.5',
                          isHunk && 'bg-sky-950/40 text-sky-300',
                          isHeader && 'text-zinc-500',
                          isAdd && 'bg-emerald-950/40 text-emerald-300',
                          isDel && 'bg-red-950/40 text-red-300',
                          !isHunk && !isHeader && !isAdd && !isDel && 'text-zinc-300'
                        )}
                      >
                        {line || ' '}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
