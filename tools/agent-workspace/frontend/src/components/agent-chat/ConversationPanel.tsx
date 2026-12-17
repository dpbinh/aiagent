import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  Info,
  Loader2,
  RotateCcw,
  Send,
  User,
} from 'lucide-react';
import { PermissionBanner } from '@/components/agent-chat/PermissionBanner';
import { Button } from '@/components/ui/button';
import type { SessionChatMessage } from '@/features/sessions/useSessionStore';
import { cn, formatRelativeTime } from '@/lib/utils';
import type {
  PermissionRecord,
  ResolvePermissionRequest,
  SessionStatus,
} from '@/types/workspace';

interface ConversationPanelProps {
  messages: SessionChatMessage[];
  status: SessionStatus | null;
  pendingPermissions: PermissionRecord[];
  onSendMessage: (content: string) => Promise<void> | void;
  onRetryMessage: (message: SessionChatMessage) => Promise<void> | void;
  onResolvePermission: (request: ResolvePermissionRequest) => Promise<void> | void;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`inline-${keyIdx++}`}
          className="rounded bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[12px] text-indigo-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`bold-${keyIdx++}`} className="font-semibold text-zinc-50">
          {token.slice(2, -2)}
        </strong>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function renderTextBlocks(text: string, blockKeyPrefix: string): React.ReactNode[] {
  const lines = text.split('\n');
  const elements: React.ReactNode[] = [];
  let listItems: { ordered: boolean; text: string }[] = [];
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const joined = paragraphLines.join('\n');
    elements.push(
      <p key={`${blockKeyPrefix}-p-${elements.length}`} className="whitespace-pre-wrap leading-relaxed">
        {renderInlineMarkdown(joined)}
      </p>
    );
    paragraphLines = [];
  };

  const flushList = () => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const ListTag = isOrdered ? 'ol' : 'ul';
    elements.push(
      <ListTag
        key={`${blockKeyPrefix}-list-${elements.length}`}
        className={cn(
          'space-y-1 pl-5 text-sm',
          isOrdered ? 'list-decimal' : 'list-disc'
        )}
      >
        {listItems.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {renderInlineMarkdown(item.text)}
          </li>
        ))}
      </ListTag>
    );
    listItems = [];
  };

  for (const line of lines) {
    const unorderedMatch = /^\s*[-*]\s+(.+)$/.exec(line);
    const orderedMatch = /^\s*\d+\.\s+(.+)$/.exec(line);

    if (unorderedMatch) {
      flushParagraph();
      if (listItems.length > 0 && listItems[0].ordered) {
        flushList();
      }
      listItems.push({ ordered: false, text: unorderedMatch[1] });
    } else if (orderedMatch) {
      flushParagraph();
      if (listItems.length > 0 && !listItems[0].ordered) {
        flushList();
      }
      listItems.push({ ordered: true, text: orderedMatch[1] });
    } else if (line.trim() === '') {
      flushParagraph();
      flushList();
    } else {
      flushList();
      paragraphLines.push(line);
    }
  }

  flushParagraph();
  flushList();

  return elements;
}

export function SafeMarkdown({ content }: { content: string }) {
  const segments: React.ReactNode[] = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let segIdx = 0;

  while ((match = fenceRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      segments.push(
        ...renderTextBlocks(content.slice(lastIndex, match.index), `seg-${segIdx++}`)
      );
    }
    const lang = match[1]?.trim();
    const code = match[2].replace(/\n$/, '');
    segments.push(
      <div
        key={`code-${segIdx++}`}
        className="my-2 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950"
      >
        {lang && (
          <div className="border-b border-zinc-800/80 bg-zinc-900/80 px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
            {lang}
          </div>
        )}
        <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-zinc-200">
          <code>{code}</code>
        </pre>
      </div>
    );
    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < content.length) {
    segments.push(...renderTextBlocks(content.slice(lastIndex), `seg-${segIdx++}`));
  }

  return <div className="space-y-2 text-sm text-zinc-200">{segments}</div>;
}

function getComposerDisabledReason(status: SessionStatus | null): string | null {
  if (!status) {
    return 'No active session selected. Start a session to chat with the coding agent.';
  }
  if (status === 'RUNNING' || status === 'WAITING_FOR_INPUT') {
    return null;
  }
  switch (status) {
    case 'CREATED':
    case 'STARTING':
      return 'Session is starting up. Messaging will unlock once the agent is ready.';
    case 'STOPPING':
      return 'Session is stopping.';
    case 'STOPPED':
      return 'Session was stopped. Start a new session to continue working on this task.';
    case 'COMPLETED':
      return 'Session has completed. Start a new session for follow-up work.';
    case 'FAILED':
      return 'Session failed. Check Session Info for error details or start a new session.';
    case 'DISCONNECTED':
      return 'Session is disconnected. Resume the session (if supported) or start a new one.';
    default:
      return `Session is in ${status} state and cannot accept messages.`;
  }
}

export function ConversationPanel({
  messages,
  status,
  pendingPermissions,
  onSendMessage,
  onRetryMessage,
  onResolvePermission,
}: ConversationPanelProps) {
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const disabledReason = getComposerDisabledReason(status);
  const canSend = disabledReason === null;
  const isAgentWorking = status === 'STARTING' || status === 'RUNNING';

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, pendingPermissions.length]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || !canSend || isSending) return;

    setDraft('');
    setIsSending(true);
    try {
      await onSendMessage(trimmed);
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  return (
    <section className="flex h-full min-h-0 flex-col bg-zinc-950">
      <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-indigo-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Conversation
          </h2>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400">
            {messages.length}
          </span>
        </div>
        {isAgentWorking && (
          <div className="flex items-center gap-1.5 text-xs text-indigo-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Agent is working…</span>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {messages.length === 0 ? (
          <div className="flex h-full min-h-[200px] flex-col items-center justify-center text-center text-zinc-500">
            <Bot className="h-8 w-8 mb-2 text-zinc-700" />
            <p className="text-sm font-medium text-zinc-400">No messages yet</p>
            <p className="mt-1 max-w-sm text-xs text-zinc-500">
              Agent responses and your follow-up instructions will stream here in real time.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'USER';
            const isSystem = msg.role === 'SYSTEM';

            return (
              <div
                key={msg.id}
                className={cn(
                  'flex gap-3',
                  isUser ? 'justify-end' : 'justify-start'
                )}
              >
                {!isUser && (
                  <div
                    className={cn(
                      'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border',
                      isSystem
                        ? 'border-zinc-700 bg-zinc-900 text-zinc-400'
                        : 'border-indigo-500/30 bg-indigo-500/15 text-indigo-300'
                    )}
                  >
                    {isSystem ? <Info className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
                  </div>
                )}

                <div
                  className={cn(
                    'max-w-[85%] rounded-xl border px-3.5 py-2.5',
                    isUser
                      ? 'border-indigo-500/30 bg-indigo-950/40 text-zinc-100'
                      : isSystem
                        ? 'border-zinc-800 bg-zinc-900/50 text-zinc-400'
                        : 'border-zinc-800 bg-zinc-900/80 text-zinc-200'
                  )}
                >
                  <div className="mb-1 flex items-center justify-between gap-3 text-[11px] text-zinc-400">
                    <span className="font-medium text-zinc-300">
                      {isUser ? 'You' : isSystem ? 'System' : 'Agent'}
                    </span>
                    <div className="flex items-center gap-2">
                      {msg.createdAt && (
                        <span className="text-[10px] text-zinc-500">
                          {formatRelativeTime(msg.createdAt)}
                        </span>
                      )}
                      {isUser && msg.deliveryStatus === 'PENDING' && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-amber-300">
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                          Sending
                        </span>
                      )}
                      {isUser && msg.deliveryStatus === 'SENT' && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-400">
                          <Check className="h-2.5 w-2.5" />
                          Sent
                        </span>
                      )}
                      {isUser && msg.deliveryStatus === 'FAILED' && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-red-400">
                          <AlertCircle className="h-2.5 w-2.5" />
                          Failed
                        </span>
                      )}
                    </div>
                  </div>

                  <SafeMarkdown content={msg.content} />

                  {isUser && msg.deliveryStatus === 'FAILED' && (
                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-red-500/20 pt-2">
                      <span className="text-[11px] text-red-300">
                        {msg.errorMessage || 'Message failed to deliver'}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => void onRetryMessage(msg)}
                      >
                        <RotateCcw className="h-3 w-3" />
                        Retry
                      </Button>
                    </div>
                  )}
                </div>

                {isUser && (
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-300">
                    <User className="h-3.5 w-3.5" />
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <PermissionBanner
        pendingPermissions={pendingPermissions}
        onResolve={onResolvePermission}
      />

      <div className="border-t border-zinc-800 bg-zinc-900/40 p-3">
        {disabledReason && (
          <div
            role="status"
            className="mb-2 flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-400"
          >
            <Info className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <span>{disabledReason}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={!canSend || isSending}
            rows={2}
            placeholder={
              canSend
                ? 'Send a follow-up instruction to the agent… (Enter to send, Shift+Enter for newline)'
                : 'Messaging unavailable'
            }
            aria-label="Message to coding agent"
            className="flex-1 resize-none rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />
          <Button
            type="submit"
            disabled={!canSend || isSending || draft.trim().length === 0}
            className="h-10 shrink-0 px-4"
          >
            {isSending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Send
          </Button>
        </form>
      </div>
    </section>
  );
}
