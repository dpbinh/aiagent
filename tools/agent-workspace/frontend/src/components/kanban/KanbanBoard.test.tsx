import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { KanbanBoard } from '@/components/kanban/KanbanBoard';
import type { BoardColumnDto, TaskDto, TaskStatus } from '@/types/workspace';

function makeTask(overrides: Partial<TaskDto>): TaskDto {
  const now = new Date().toISOString();
  return {
    id: 'task-1',
    boardId: 'default',
    taskKey: 'TASK-1',
    title: 'Sample Task',
    description: null,
    status: 'TODO',
    priority: 'MEDIUM',
    labels: [],
    order: 0,
    repositoryId: null,
    activeSessionId: null,
    activeSession: null,
    createdBy: 'local-user',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function buildColumns(tasks: TaskDto[]): BoardColumnDto[] {
  const statuses: TaskStatus[] = ['BACKLOG', 'TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'];
  return statuses.map((status) => ({
    status,
    tasks: tasks.filter((t) => t.status === status),
  }));
}

describe('KanbanBoard confirmation dialogs', () => {
  it('renders all 5 Kanban columns', () => {
    render(
      <KanbanBoard
        columns={buildColumns([])}
        repositories={[]}
        autoStartOnInProgress={false}
        onSelectTask={vi.fn()}
        onEditTask={vi.fn()}
        onTransitionTask={vi.fn().mockResolvedValue({})}
      />
    );

    expect(screen.getByTestId('kanban-column-BACKLOG')).toBeInTheDocument();
    expect(screen.getByTestId('kanban-column-TODO')).toBeInTheDocument();
    expect(screen.getByTestId('kanban-column-IN_PROGRESS')).toBeInTheDocument();
    expect(screen.getByTestId('kanban-column-REVIEW')).toBeInTheDocument();
    expect(screen.getByTestId('kanban-column-DONE')).toBeInTheDocument();
  });

  it('opens confirmation modal on Todo -> In Progress when autoStartOnInProgress is false', async () => {
    const user = userEvent.setup();
    const onTransitionTask = vi.fn().mockResolvedValue({});
    const transitionRef = React.createRef<
      ((taskId: string, targetStatus: TaskStatus) => void) | null
    >();

    const todoTask = makeTask({ id: 't-todo', taskKey: 'TASK-10', status: 'TODO' });

    render(
      <KanbanBoard
        columns={buildColumns([todoTask])}
        repositories={[]}
        autoStartOnInProgress={false}
        defaultProvider="ANTIGRAVITY"
        onSelectTask={vi.fn()}
        onEditTask={vi.fn()}
        onTransitionTask={onTransitionTask}
        transitionHandlerRef={transitionRef}
      />
    );

    act(() => {
      transitionRef.current?.('t-todo', 'IN_PROGRESS');
    });

    expect(
      screen.getByText('Start Antigravity session in a new Git worktree?')
    ).toBeInTheDocument();

    // Cancelling should NOT trigger transition
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onTransitionTask).not.toHaveBeenCalled();

    // Trigger again and confirm
    act(() => {
      transitionRef.current?.('t-todo', 'IN_PROGRESS');
    });
    await user.click(screen.getByRole('button', { name: 'Start Session' }));

    expect(onTransitionTask).toHaveBeenCalledTimes(1);
    expect(onTransitionTask).toHaveBeenCalledWith(
      't-todo',
      expect.objectContaining({
        targetStatus: 'IN_PROGRESS',
        startSession: true,
        idempotencyKey: expect.any(String),
      })
    );
  });

  it('immediately transitions Todo -> In Progress when autoStartOnInProgress is true', async () => {
    const onTransitionTask = vi.fn().mockResolvedValue({});
    const transitionRef = React.createRef<
      ((taskId: string, targetStatus: TaskStatus) => void) | null
    >();

    const todoTask = makeTask({ id: 't-auto', taskKey: 'TASK-11', status: 'TODO' });

    render(
      <KanbanBoard
        columns={buildColumns([todoTask])}
        repositories={[]}
        autoStartOnInProgress={true}
        onSelectTask={vi.fn()}
        onEditTask={vi.fn()}
        onTransitionTask={onTransitionTask}
        transitionHandlerRef={transitionRef}
      />
    );

    await act(async () => {
      transitionRef.current?.('t-auto', 'IN_PROGRESS');
    });

    expect(
      screen.queryByText(/session in a new Git worktree/i)
    ).not.toBeInTheDocument();
    expect(onTransitionTask).toHaveBeenCalledTimes(1);
  });

  it('opens Stop / Keep Running / Cancel confirmation modal on In Progress -> Todo when session is active', async () => {
    const user = userEvent.setup();
    const onTransitionTask = vi.fn().mockResolvedValue({});
    const transitionRef = React.createRef<
      ((taskId: string, targetStatus: TaskStatus) => void) | null
    >();

    const runningTask = makeTask({
      id: 't-run',
      taskKey: 'TASK-20',
      status: 'IN_PROGRESS',
      activeSessionId: 'sess-20',
      activeSession: {
        sessionId: 'sess-20',
        status: 'RUNNING',
        provider: 'ANTIGRAVITY',
        lastActivityAt: new Date().toISOString(),
        needsAttention: false,
      },
    });

    render(
      <KanbanBoard
        columns={buildColumns([runningTask])}
        repositories={[]}
        autoStartOnInProgress={false}
        onSelectTask={vi.fn()}
        onEditTask={vi.fn()}
        onTransitionTask={onTransitionTask}
        transitionHandlerRef={transitionRef}
      />
    );

    // Cancel Drag
    act(() => {
      transitionRef.current?.('t-run', 'TODO');
    });
    expect(
      screen.getByText('Active agent session is still running')
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel Drag' }));
    expect(onTransitionTask).not.toHaveBeenCalled();

    // Keep Running
    act(() => {
      transitionRef.current?.('t-run', 'TODO');
    });
    await user.click(screen.getByRole('button', { name: 'Keep Running' }));
    expect(onTransitionTask).toHaveBeenCalledWith(
      't-run',
      expect.objectContaining({
        targetStatus: 'TODO',
        sessionAction: 'KEEP_RUNNING',
        idempotencyKey: expect.any(String),
      })
    );

    // Stop Session
    act(() => {
      transitionRef.current?.('t-run', 'REVIEW');
    });
    await user.click(screen.getByRole('button', { name: 'Stop Session' }));
    expect(onTransitionTask).toHaveBeenCalledWith(
      't-run',
      expect.objectContaining({
        targetStatus: 'REVIEW',
        sessionAction: 'STOP',
        idempotencyKey: expect.any(String),
      })
    );
  });
});
