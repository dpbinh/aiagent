import { useEffect, useRef, useState } from 'react';
import { Lock, Pause, Play, Terminal as TerminalIcon, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { TerminalLine } from '@/features/sessions/useSessionStore';
import { cn } from '@/lib/utils';

interface TerminalPanelProps {
  lines: TerminalLine[];
  onClearView: () => void;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function TerminalPanel({ lines, onClearView }: TerminalPanelProps) {
  const [autoScrollPaused, setAutoScrollPaused] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!autoScrollPaused) {
      bottomRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    }
  }, [lines.length, autoScrollPaused]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-zinc-950">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/60 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <TerminalIcon className="h-3.5 w-3.5 text-zinc-400" />
          <span className="text-xs font-medium text-zinc-300">Terminal Output</span>
          <Badge variant="secondary" className="gap-1 text-[10px]">
            <Lock className="h-2.5 w-2.5" />
            Read-only
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setAutoScrollPaused((prev) => !prev)}
          >
            {autoScrollPaused ? (
              <>
                <Play className="h-3 w-3 text-emerald-400" />
                Resume Auto-Scroll
              </>
            ) : (
              <>
                <Pause className="h-3 w-3 text-amber-400" />
                Pause Auto-Scroll
              </>
            )}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-zinc-400 hover:text-zinc-200"
            onClick={onClearView}
            title="Clears local terminal view only; persisted logs in DB are not deleted"
          >
            <Trash2 className="h-3 w-3" />
            Clear View
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-[#0a0a0c] p-3 font-mono text-xs leading-relaxed">
        {lines.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center text-center text-zinc-600">
            <TerminalIcon className="h-6 w-6 mb-2" />
            <p className="text-xs">No terminal output captured in current view.</p>
          </div>
        ) : (
          <div className="space-y-0.5">
            {lines.map((entry) => {
              const isStderr = entry.stream.toLowerCase() === 'stderr';
              return (
                <div
                  key={entry.id}
                  className={cn(
                    'flex items-start gap-2 rounded px-1.5 py-0.5',
                    isStderr ? 'bg-red-950/25 text-amber-300' : 'text-zinc-200'
                  )}
                >
                  <span className="shrink-0 select-none text-[10px] text-zinc-600">
                    {formatTime(entry.occurredAt)}
                  </span>
                  <span
                    className={cn(
                      'shrink-0 select-none rounded px-1 text-[9px] uppercase',
                      isStderr
                        ? 'bg-red-500/20 text-red-300'
                        : 'bg-zinc-800 text-zinc-400'
                    )}
                  >
                    {isStderr ? 'err' : 'out'}
                  </span>
                  <span className="whitespace-pre-wrap break-all">{entry.line}</span>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}
      </div>
    </div>
  );
}
