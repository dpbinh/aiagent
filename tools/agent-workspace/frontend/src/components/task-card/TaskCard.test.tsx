import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  SESSION_STATUS_META,
  TaskCard,
} from '@/components/task-card/TaskCard';
import type {
  RepositoryDto,
  SessionStatus,
  TaskDto,
} from '@/types/workspace';

const baseTask: TaskDto = {
  id: 'task-1',
  boardId: 'default',
  taskKey: 'TASK-101',
  title: 'Implement OAuth2 token refresh',
  description: 'Refresh expired access tokens transparently.',
  status: 'IN_PROGRESS',
  priority: 'HIGH',
  labels: ['auth', 'backend'],
  order: 0,
  repositoryId: 'repo-1',
  activeSessionId: 'sess-1',
  activeSession: {
    sessionId: 'sess-1',
    status: 'RUNNING',
    provider: 'ANTIGRAVITY',
    lastActivityAt: new Date().toISOString(),
    needsAttention: false,
    branchName: 'agent/task-101',
  },
  createdBy: 'local-user',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const sampleRepo: RepositoryDto = {
  id: 'repo-1',
  name: 'core-api',
  cloneUrl: 'https://github.com/org/core-api.git',
  localPath: '/workspaces/repos/core-api',
  defaultBranch: 'main',
  credentialRef: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('TaskCard', () => {
  it('renders task metadata, repo/branch, provider badge, and labels', () => {
    render(<TaskCard task={baseTask} repository={sampleRepo} />);

    expect(screen.getByText('TASK-101')).toBeInTheDocument();
    expect(screen.getByText('Implement OAuth2 token refresh')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText('auth')).toBeInTheDocument();
    expect(screen.getByText('backend')).toBeInTheDocument();
    expect(screen.getByText('Antigravity')).toBeInTheDocument();
    expect(screen.getByText(/core-api \/ agent\/task-101/)).toBeInTheDocument();
    expect(screen.queryByTestId('attention-indicator')).not.toBeInTheDocument();
  });

  it.each(Object.keys(SESSION_STATUS_META) as SessionStatus[])(
    'renders badge for session status %s',
    (status) => {
      const task: TaskDto = {
        ...baseTask,
        activeSession: {
          ...baseTask.activeSession!,
          status,
          needsAttention: status === 'WAITING_FOR_INPUT',
        },
      };
      render(<TaskCard task={task} repository={sampleRepo} />);

      expect(screen.getByTestId('session-status-badge')).toHaveTextContent(
        SESSION_STATUS_META[status].label
      );

      if (status === 'WAITING_FOR_INPUT') {
        expect(screen.getByTestId('attention-indicator')).toBeInTheDocument();
      } else {
        expect(screen.queryByTestId('attention-indicator')).not.toBeInTheDocument();
      }
    }
  );

  it('invokes onSelect on card click and onEdit without bubbling on edit button click', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onEdit = vi.fn();

    render(
      <TaskCard
        task={baseTask}
        repository={sampleRepo}
        onSelect={onSelect}
        onEdit={onEdit}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Edit TASK-101' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('task-card-TASK-101'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(baseTask);
  });
});
