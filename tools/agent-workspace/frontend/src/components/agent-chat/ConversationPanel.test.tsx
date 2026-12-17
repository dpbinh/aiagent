import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ConversationPanel } from '@/components/agent-chat/ConversationPanel';
import type { SessionChatMessage } from '@/features/sessions/useSessionStore';
import type { PermissionRecord } from '@/types/workspace';

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

describe('ConversationPanel & PermissionBanner', () => {
  it('renders safe markdown (code blocks, inline code, bold, lists) and sends messages when RUNNING', async () => {
    const user = userEvent.setup();
    const onSendMessage = vi.fn();

    const messages: SessionChatMessage[] = [
      {
        id: 'm-1',
        sessionId: 'sess-1',
        role: 'AGENT',
        content:
          'Updated **auth** module:\n- Added `verifyToken`\n\n```ts\nexport const ok = true;\n```',
        deliveryStatus: 'SENT',
        createdAt: '2026-12-16T10:00:00Z',
      },
    ];

    render(
      <ConversationPanel
        messages={messages}
        status="RUNNING"
        pendingPermissions={[]}
        onSendMessage={onSendMessage}
        onRetryMessage={vi.fn()}
        onResolvePermission={vi.fn()}
      />
    );

    expect(screen.getByText('auth').tagName).toBe('STRONG');
    expect(screen.getByText('verifyToken').tagName).toBe('CODE');
    expect(screen.getByText('export const ok = true;')).toBeInTheDocument();
    expect(screen.getByText('Agent is working…')).toBeInTheDocument();

    const textarea = screen.getByLabelText('Message to coding agent');
    await user.type(textarea, 'Please add unit tests');
    await user.click(screen.getByRole('button', { name: /send/i }));

    expect(onSendMessage).toHaveBeenCalledWith('Please add unit tests');
  });

  it('disables composer with a clear reason banner when session is STOPPED', () => {
    render(
      <ConversationPanel
        messages={[]}
        status="STOPPED"
        pendingPermissions={[]}
        onSendMessage={vi.fn()}
        onRetryMessage={vi.fn()}
        onResolvePermission={vi.fn()}
      />
    );

    expect(screen.getByLabelText('Message to coding agent')).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(/session was stopped/i);
  });

  it('allows retrying failed user messages', async () => {
    const user = userEvent.setup();
    const onRetryMessage = vi.fn();

    const failedMsg: SessionChatMessage = {
      id: 'local-fail-1',
      sessionId: 'sess-1',
      role: 'USER',
      content: 'Run build',
      deliveryStatus: 'FAILED',
      createdAt: '2026-12-16T10:00:00Z',
      errorMessage: 'Connection dropped',
    };

    render(
      <ConversationPanel
        messages={[failedMsg]}
        status="RUNNING"
        pendingPermissions={[]}
        onSendMessage={vi.fn()}
        onRetryMessage={onRetryMessage}
        onResolvePermission={vi.fn()}
      />
    );

    expect(screen.getByText('Failed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetryMessage).toHaveBeenCalledWith(failedMsg);
  });

  it('renders PermissionBanner options and resolves Allow / Deny decisions', async () => {
    const user = userEvent.setup();
    const onResolvePermission = vi.fn();

    const pending: PermissionRecord[] = [
      {
        requestId: 'perm-42',
        title: 'Execute shell command',
        description: 'rm -rf dist && npm run build',
        toolName: 'bash',
        options: [
          { optionId: 'allow_once', label: 'Allow once', kind: 'allow_once' },
          { optionId: 'reject_once', label: 'Deny', kind: 'reject_once' },
        ],
        status: 'PENDING',
        decision: null,
        selectedOptionId: null,
        note: null,
        requestedAt: '2026-12-16T10:00:00Z',
        resolvedAt: null,
      },
    ];

    render(
      <ConversationPanel
        messages={[]}
        status="WAITING_FOR_INPUT"
        pendingPermissions={pending}
        onSendMessage={vi.fn()}
        onRetryMessage={vi.fn()}
        onResolvePermission={onResolvePermission}
      />
    );

    expect(screen.getByText('Execute shell command')).toBeInTheDocument();
    expect(screen.getByText('rm -rf dist && npm run build')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Allow once' }));
    expect(onResolvePermission).toHaveBeenCalledWith({
      requestId: 'perm-42',
      decision: 'ALLOW',
      optionId: 'allow_once',
    });

    await user.click(screen.getByRole('button', { name: 'Deny' }));
    expect(onResolvePermission).toHaveBeenCalledWith({
      requestId: 'perm-42',
      decision: 'DENY',
      optionId: 'reject_once',
    });
  });
});
