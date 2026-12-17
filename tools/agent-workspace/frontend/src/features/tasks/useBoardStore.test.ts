import { describe, expect, it } from 'vitest';
import { applyWorkspaceEventToBoard } from '@/features/tasks/useBoardStore';
import type { BoardResponse, EventEnvelope } from '@/types/workspace';

function makeBoard(): BoardResponse {
  const now = '2026-12-16T10:00:00Z';
  return {
    boardId: 'default',
    columns: [
      {
        status: 'IN_PROGRESS',
        tasks: [
          {
            id: 'task-1',
            boardId: 'default',
            taskKey: 'TASK-1',
            title: 'Implement feature',
            description: null,
            status: 'IN_PROGRESS',
            priority: 'MEDIUM',
            labels: [],
            order: 0,
            repositoryId: null,
            activeSessionId: 'sess-1',
            activeSession: {
              sessionId: 'sess-1',
              status: 'WAITING_FOR_INPUT',
              provider: 'ANTIGRAVITY',
              lastActivityAt: now,
              needsAttention: true,
            },
            createdBy: 'local-user',
            createdAt: now,
            updatedAt: now,
          },
        ],
      },
    ],
  };
}

describe('applyWorkspaceEventToBoard', () => {
  it('sets activeSession.status to RUNNING on PERMISSION_RESOLVED instead of reading payload.status', () => {
    const board = makeBoard();
    const resolvedEvent: EventEnvelope = {
      eventId: 'ev-perm-resolved',
      taskId: 'task-1',
      sessionId: 'sess-1',
      eventType: 'PERMISSION_RESOLVED',
      occurredAt: '2026-12-16T10:01:00Z',
      sequence: 5,
      payload: {
        requestId: 'perm-1',
        decision: 'ALLOW',
        status: 'APPROVED',
      },
    };

    const next = applyWorkspaceEventToBoard(board, resolvedEvent);
    const updatedTask = next.columns[0].tasks[0];
    expect(updatedTask.activeSession?.status).toBe('RUNNING');
    expect(updatedTask.activeSession?.needsAttention).toBe(false);
  });

  it('reads payload.status for SESSION_STATUS_CHANGED events', () => {
    const board = makeBoard();
    const statusEvent: EventEnvelope = {
      eventId: 'ev-status',
      taskId: 'task-1',
      sessionId: 'sess-1',
      eventType: 'SESSION_STATUS_CHANGED',
      occurredAt: '2026-12-16T10:02:00Z',
      sequence: 6,
      payload: {
        previousStatus: 'WAITING_FOR_INPUT',
        status: 'STOPPED',
      },
    };

    const next = applyWorkspaceEventToBoard(board, statusEvent);
    const updatedTask = next.columns[0].tasks[0];
    expect(updatedTask.activeSession?.status).toBe('STOPPED');
  });
});
