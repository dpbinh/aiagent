import type { Session } from '@agy-web/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TabBar } from '../src/components/TabBar';
import { makeSession } from './helpers';

describe('TabBar', () => {
  it('renders only sessions with view=open including stopped tabs', () => {
    const sessions: Session[] = [
      makeSession({ id: 's1', name: 'Open One', view: 'open', status: 'open', order: 1 }),
      makeSession({ id: 's2', name: 'Detached Two', view: 'detached', status: 'detached', order: 2 }),
      makeSession({ id: 's3', name: 'Stopped Open', view: 'open', status: 'stopped', order: 3 }),
    ];

    render(
      <TabBar
        sessions={sessions}
        activeId="s1"
        unread={() => false}
        onSelect={vi.fn()}
        onRename={vi.fn()}
        onDetach={vi.fn()}
        onKill={vi.fn()}
      />,
    );

    expect(screen.getByText('Open One')).toBeInTheDocument();
    expect(screen.getByText('Stopped Open')).toBeInTheDocument();
    expect(screen.queryByText('Detached Two')).not.toBeInTheDocument();
  });

  it('shows unread dot when unread(id) is true and session is running', () => {
    const sessions: Session[] = [
      makeSession({ id: 's1', name: 'Active', status: 'open', order: 1 }),
      makeSession({ id: 's2', name: 'Background', status: 'open', order: 2 }),
    ];

    render(
      <TabBar
        sessions={sessions}
        activeId="s1"
        unread={(id) => id === 's2'}
        onSelect={vi.fn()}
        onRename={vi.fn()}
        onDetach={vi.fn()}
        onKill={vi.fn()}
      />,
    );

    const unreadDots = screen.getAllByLabelText('Unread activity');
    expect(unreadDots).toHaveLength(1);
    expect(unreadDots[0]).toHaveAttribute('data-unread', 'true');
  });

  it('renders StatusDot labels for waiting, done, error, working, and unread fallback', () => {
    const sessions: Session[] = [
      makeSession({ id: 's1', name: 'Wait', status: 'open', order: 1 }),
      makeSession({ id: 's2', name: 'Finish', status: 'open', order: 2 }),
      makeSession({ id: 's3', name: 'Fail', status: 'open', order: 3 }),
      makeSession({ id: 's4', name: 'Busy', status: 'open', order: 4 }),
      makeSession({ id: 's5', name: 'Legacy', status: 'open', order: 5 }),
    ];

    const stateMap: Record<string, 'waiting' | 'done' | 'error' | 'working' | undefined> = {
      s1: 'waiting',
      s2: 'done',
      s3: 'error',
      s4: 'working',
      s5: undefined,
    };

    render(
      <TabBar
        sessions={sessions}
        activeId="s4"
        unread={(id) => id === 's5'}
        workState={(id) => stateMap[id]}
        onSelect={vi.fn()}
        onRename={vi.fn()}
        onDetach={vi.fn()}
        onKill={vi.fn()}
      />,
    );

    expect(screen.getByLabelText('Waiting for input')).toHaveAttribute('data-status', 'waiting');
    expect(screen.getByLabelText('Done')).toHaveAttribute('data-status', 'done');
    expect(screen.getByLabelText('Error')).toHaveAttribute('data-status', 'error');
    expect(screen.getByLabelText('Working')).toHaveAttribute('data-status', 'working');
    expect(screen.getByLabelText('Unread activity')).toHaveAttribute('data-unread', 'true');
  });

  it('commits inline rename on Enter and cancels on Escape', async () => {
    const user = userEvent.setup();
    const onRename = vi.fn();
    const sessions = [makeSession({ id: 's1', name: 'Original' })];

    render(
      <TabBar
        sessions={sessions}
        activeId="s1"
        unread={() => false}
        onSelect={vi.fn()}
        onRename={onRename}
        onDetach={vi.fn()}
        onKill={vi.fn()}
      />,
    );

    await user.dblClick(screen.getByText('Original'));
    const input = screen.getByLabelText('Rename Original');
    await user.clear(input);
    await user.type(input, 'New Name{Enter}');
    expect(onRename).toHaveBeenCalledWith('s1', 'New Name');

    await user.dblClick(screen.getByText('Original'));
    const input2 = screen.getByLabelText('Rename Original');
    await user.clear(input2);
    await user.type(input2, 'Ignored{Escape}');
    expect(onRename).toHaveBeenCalledTimes(1);
  });

  it('asks confirm before killing and calls detach on detach click or middle click', async () => {
    const user = userEvent.setup();
    const onKill = vi.fn();
    const onDetach = vi.fn();
    const confirmSpy = vi.spyOn(window, 'confirm');
    const sessions = [makeSession({ id: 's1', name: 'Worker' })];

    render(
      <TabBar
        sessions={sessions}
        activeId="s1"
        unread={() => false}
        onSelect={vi.fn()}
        onRename={vi.fn()}
        onDetach={onDetach}
        onKill={onKill}
      />,
    );

    confirmSpy.mockReturnValueOnce(false);
    await user.click(screen.getByLabelText('Close Worker'));
    expect(confirmSpy).toHaveBeenCalledWith(
      'Kill session "Worker"? The agent process will be terminated.',
    );
    expect(onKill).not.toHaveBeenCalled();

    confirmSpy.mockReturnValueOnce(true);
    await user.click(screen.getByLabelText('Close Worker'));
    expect(onKill).toHaveBeenCalledWith('s1');

    await user.click(screen.getByLabelText('Detach Worker'));
    expect(onDetach).toHaveBeenCalledWith('s1');

    const tab = screen.getByRole('tab');
    fireEvent.mouseUp(tab, { button: 1 });
    fireEvent(tab, new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    expect(onDetach).toHaveBeenCalledTimes(2);

    confirmSpy.mockRestore();
  });
});
