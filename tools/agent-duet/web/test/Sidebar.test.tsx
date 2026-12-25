import type { Session } from '@agy-web/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Sidebar } from '../src/components/Sidebar';
import { makeSession } from './helpers';

describe('Sidebar', () => {
  it('groups sessions by status and shows live/MAX badge', () => {
    const sessions: Session[] = [
      makeSession({ id: 's1', name: 'OpenSess', status: 'open', view: 'open', order: 1 }),
      makeSession({ id: 's2', name: 'DetachedSess', status: 'detached', view: 'detached', order: 2 }),
      makeSession({ id: 's3', name: 'StoppedSess', status: 'stopped', view: 'open', order: 3 }),
    ];

    render(
      <Sidebar
        sessions={sessions}
        activeId="s1"
        maxSessions={10}
        unread={() => false}
        onOpenSession={vi.fn()}
        onRestart={vi.fn()}
        onNewSession={vi.fn()}
      />,
    );

    expect(screen.getByLabelText('Running sessions 2 of 10')).toHaveTextContent('2/10');

    const openSection = screen.getByRole('region', { name: 'Open' });
    expect(within(openSection).getByText('OpenSess')).toBeInTheDocument();
    expect(within(openSection).queryByRole('button', { name: /Restart/ })).not.toBeInTheDocument();

    const detachedSection = screen.getByRole('region', { name: 'Detached' });
    expect(within(detachedSection).getByText('DetachedSess')).toBeInTheDocument();
    expect(within(detachedSection).queryByRole('button', { name: /Restart/ })).not.toBeInTheDocument();

    const stoppedSection = screen.getByRole('region', { name: 'Stopped' });
    expect(within(stoppedSection).getByText('StoppedSess')).toBeInTheDocument();
    expect(within(stoppedSection).getByRole('button', { name: 'Restart StoppedSess' })).toBeInTheDocument();
  });

  it('reopens detached session on click and restarts stopped session via Restart button', async () => {
    const user = userEvent.setup();
    const onOpenSession = vi.fn();
    const onRestart = vi.fn();

    const sessions: Session[] = [
      makeSession({ id: 's2', name: 'DetachedSess', status: 'detached', view: 'detached', order: 1 }),
      makeSession({ id: 's3', name: 'StoppedSess', status: 'stopped', view: 'open', order: 2 }),
    ];

    render(
      <Sidebar
        sessions={sessions}
        activeId={null}
        maxSessions={10}
        unread={() => false}
        onOpenSession={onOpenSession}
        onRestart={onRestart}
        onNewSession={vi.fn()}
      />,
    );

    await user.click(screen.getByText('DetachedSess'));
    expect(onOpenSession).toHaveBeenCalledWith('s2');

    await user.click(screen.getByRole('button', { name: 'Restart StoppedSess' }));
    expect(onRestart).toHaveBeenCalledWith('s3');
    expect(onOpenSession).not.toHaveBeenCalledWith('s3');
  });
});
