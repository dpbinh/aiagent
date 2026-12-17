import { beforeEach, describe, expect, it } from 'vitest';
import { useSessionStore } from '@/features/sessions/useSessionStore';
import type { EventEnvelope, SessionDetailDto } from '@/types/workspace';

function makeEvent(overrides: Partial<EventEnvelope> & { eventId: string; sequence: number }): EventEnvelope {
  return {
    taskId: 'task-1',
    sessionId: 'sess-1',
    eventType: 'AGENT_THOUGHT_OR_PROGRESS',
    occurredAt: '2026-12-16T10:00:00Z',
    payload: {},
    ...overrides,
  };
}

describe('useSessionStore', () => {
  beforeEach(() => {
    useSessionStore.getState().resetSession();
  });

  it('deduplicates events by eventId and orders activities by sequence', () => {
    const store = useSessionStore.getState();

    store.applyEvents('sess-1', [
      makeEvent({ eventId: 'ev-3', sequence: 3, eventType: 'AGENT_THOUGHT_OR_PROGRESS', payload: { message: 'third' } }),
      makeEvent({ eventId: 'ev-1', sequence: 1, eventType: 'SESSION_STARTED', payload: { branchName: 'agent/task-1' } }),
      makeEvent({ eventId: 'ev-2', sequence: 2, eventType: 'AGENT_THOUGHT_OR_PROGRESS', payload: { message: 'second' } }),
    ]);

    // Replay duplicate ev-2 plus new ev-4 (simulating WS + catch-up overlap)
    store.applyEvents('sess-1', [
      makeEvent({ eventId: 'ev-2', sequence: 2, eventType: 'AGENT_THOUGHT_OR_PROGRESS', payload: { message: 'second' } }),
      makeEvent({ eventId: 'ev-4', sequence: 4, eventType: 'FILE_CHANGED', payload: { path: 'src/index.ts' } }),
    ]);

    const session = useSessionStore.getState().sessions['sess-1'];
    expect(session.lastSequence).toBe(4);
    expect(session.status).toBe('RUNNING');
    expect(session.activities.map((a) => a.sequence)).toEqual([1, 2, 3, 4]);
    expect(session.seenEventIds.size).toBe(4);
    expect(session.lastFileChangeAt).toBe(1);
  });

  it('concatenates streaming AGENT_MESSAGE chunks sharing the same messageId', () => {
    const store = useSessionStore.getState();

    store.applyEvents('sess-1', [
      makeEvent({
        eventId: 'ev-10',
        sequence: 10,
        eventType: 'AGENT_MESSAGE',
        payload: { messageId: 'step-1', text: 'Hello ' },
      }),
      makeEvent({
        eventId: 'ev-11',
        sequence: 11,
        eventType: 'AGENT_MESSAGE',
        payload: { messageId: 'step-1', text: 'world!' },
      }),
      makeEvent({
        eventId: 'ev-12',
        sequence: 12,
        eventType: 'AGENT_MESSAGE',
        payload: { messageId: 'step-2', text: 'Next turn.' },
      }),
    ]);

    const session = useSessionStore.getState().sessions['sess-1'];
    expect(session.messages).toHaveLength(2);
    expect(session.messages[0].content).toBe('Hello world!');
    expect(session.messages[1].content).toBe('Next turn.');
  });

  it('tracks permission requests and removes them when resolved', () => {
    const store = useSessionStore.getState();

    store.applyEvents('sess-1', [
      makeEvent({ eventId: 'ev-1', sequence: 1, eventType: 'SESSION_STARTED' }),
      makeEvent({
        eventId: 'ev-2',
        sequence: 2,
        eventType: 'PERMISSION_REQUESTED',
        payload: {
          requestId: 'perm-1',
          title: 'Run shell command',
          description: 'npm test',
          toolName: 'bash',
          options: [
            { optionId: 'allow_once', label: 'Allow once', kind: 'allow_once' },
            { optionId: 'reject_once', label: 'Deny', kind: 'reject_once' },
          ],
        },
      }),
    ]);

    let session = useSessionStore.getState().sessions['sess-1'];
    expect(session.status).toBe('WAITING_FOR_INPUT');
    expect(session.pendingPermissions).toHaveLength(1);
    expect(session.pendingPermissions[0].requestId).toBe('perm-1');
    expect(session.pendingPermissions[0].options).toHaveLength(2);

    store.applyEvents('sess-1', [
      makeEvent({
        eventId: 'ev-3',
        sequence: 3,
        eventType: 'PERMISSION_RESOLVED',
        payload: { requestId: 'perm-1', decision: 'APPROVE', status: 'APPROVED' },
      }),
      makeEvent({
        eventId: 'ev-4',
        sequence: 4,
        eventType: 'SESSION_STATUS_CHANGED',
        payload: { previousStatus: 'WAITING_FOR_INPUT', status: 'RUNNING' },
      }),
    ]);

    session = useSessionStore.getState().sessions['sess-1'];
    expect(session.pendingPermissions).toHaveLength(0);
    expect(session.status).toBe('RUNNING');
  });

  it('clears terminal view locally without resetting lastSequence or seenEventIds', () => {
    const store = useSessionStore.getState();

    store.applyEvents('sess-1', [
      makeEvent({
        eventId: 'ev-1',
        sequence: 1,
        eventType: 'COMMAND_OUTPUT',
        payload: { stream: 'stdout', line: 'Building...' },
      }),
      makeEvent({
        eventId: 'ev-2',
        sequence: 2,
        eventType: 'COMMAND_OUTPUT',
        payload: { stream: 'stderr', line: 'Warning: deprecated' },
      }),
    ]);

    expect(useSessionStore.getState().sessions['sess-1'].terminalLines).toHaveLength(2);

    store.clearTerminalView('sess-1');

    const session = useSessionStore.getState().sessions['sess-1'];
    expect(session.terminalLines).toHaveLength(0);
    expect(session.lastSequence).toBe(2);
    expect(session.seenEventIds.has('ev-1')).toBe(true);
    expect(session.seenEventIds.has('ev-2')).toBe(true);
  });

  it('hydrates session detail while preserving failed optimistic messages', () => {
    const store = useSessionStore.getState();
    store.addOptimisticMessage('sess-1', 'local-1', 'Retry me');
    store.markOptimisticMessageFailed('sess-1', 'local-1', 'Network timeout');

    const detail: SessionDetailDto = {
      id: 'sess-1',
      taskId: 'task-1',
      taskKey: 'TASK-1',
      workspaceId: 'default',
      provider: 'MOCK',
      externalSessionId: 'ext-1',
      status: 'RUNNING',
      workspacePath: '/workspaces/task-1',
      branchName: 'agent/task-1',
      processId: 1234,
      capabilities: {
        supportsResume: false,
        supportsFork: false,
        supportsCancel: true,
        supportsStreaming: true,
        supportsPermissions: true,
      },
      startedAt: '2026-12-16T10:00:00Z',
      endedAt: null,
      lastActivityAt: '2026-12-16T10:01:00Z',
      errorCode: null,
      errorMessage: null,
      messages: [
        {
          id: 'srv-1',
          sessionId: 'sess-1',
          role: 'AGENT',
          content: 'Ready to help.',
          deliveryStatus: 'SENT',
          createdAt: '2026-12-16T10:00:05Z',
        },
      ],
      permissions: [],
      pendingPermissions: [],
    };

    store.hydrateSession(detail);

    const session = useSessionStore.getState().sessions['sess-1'];
    expect(session.status).toBe('RUNNING');
    expect(session.messages).toHaveLength(2);
    expect(session.messages[0].id).toBe('srv-1');
    expect(session.messages[1].id).toBe('local-1');
    expect(session.messages[1].deliveryStatus).toBe('FAILED');
  });

  it('does not duplicate hydrated AGENT_MESSAGE bubbles when catch-up replays events from sequence=1', () => {
    const store = useSessionStore.getState();

    const detail: SessionDetailDto = {
      id: 'sess-1',
      taskId: 'task-1',
      taskKey: 'TASK-1',
      workspaceId: 'default',
      provider: 'MOCK',
      externalSessionId: 'ext-1',
      status: 'RUNNING',
      workspacePath: '/workspaces/task-1',
      branchName: 'agent/task-1',
      processId: 1234,
      capabilities: null,
      startedAt: '2026-12-16T10:00:00Z',
      endedAt: null,
      lastActivityAt: '2026-12-16T10:01:00Z',
      errorCode: null,
      errorMessage: null,
      messages: [
        {
          id: 'mongo-msg-1',
          sessionId: 'sess-1',
          externalMessageId: 'step-1',
          role: 'AGENT',
          content: 'Hello world!',
          deliveryStatus: 'SENT',
          createdAt: '2026-12-16T10:00:05Z',
        },
        {
          id: 'mongo-msg-2',
          sessionId: 'sess-1',
          externalMessageId: null,
          role: 'AGENT',
          content: 'Summary complete.',
          deliveryStatus: 'SENT',
          createdAt: '2026-12-16T10:00:10Z',
        },
      ],
      permissions: [],
      pendingPermissions: [],
    };

    store.hydrateSession(detail);

    // Simulate catchUpEvents() replaying AGENT_MESSAGE events from sequence=1
    store.applyEvents('sess-1', [
      makeEvent({
        eventId: 'ev-1',
        sequence: 1,
        eventType: 'AGENT_MESSAGE',
        payload: { messageId: 'step-1', text: 'Hello ' },
      }),
      makeEvent({
        eventId: 'ev-2',
        sequence: 2,
        eventType: 'AGENT_MESSAGE',
        payload: { messageId: 'step-1', text: 'world!' },
      }),
      makeEvent({
        eventId: 'ev-3',
        sequence: 3,
        eventType: 'AGENT_MESSAGE',
        payload: { text: 'Summary complete.' },
      }),
    ]);

    let session = useSessionStore.getState().sessions['sess-1'];
    expect(session.messages).toHaveLength(2);
    expect(session.messages[0].externalMessageId).toBe('step-1');
    expect(session.messages[0].content).toBe('Hello world!');
    expect(session.messages[1].content).toBe('Summary complete.');

    // Subsequent live chunks for step-1 or a new messageId still append normally
    store.applyEvents('sess-1', [
      makeEvent({
        eventId: 'ev-4',
        sequence: 4,
        eventType: 'AGENT_MESSAGE',
        payload: { messageId: 'step-1', text: ' Ready.' },
      }),
      makeEvent({
        eventId: 'ev-5',
        sequence: 5,
        eventType: 'AGENT_MESSAGE',
        payload: { messageId: 'step-2', text: 'Follow-up.' },
      }),
    ]);

    session = useSessionStore.getState().sessions['sess-1'];
    expect(session.messages).toHaveLength(3);
    expect(session.messages[0].content).toBe('Hello world! Ready.');
    expect(session.messages[2].content).toBe('Follow-up.');
  });
});
