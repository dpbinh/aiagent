import type { Session } from '@agy-web/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DetachedMenu } from '../src/components/DetachedMenu';
import { makeSession } from './helpers';

describe('DetachedMenu', () => {
  it('renders nothing when no session is detached', () => {
    const { container } = render(
      <DetachedMenu
        sessions={[makeSession({ id: 's1', view: 'open' })]}
        unread={() => false}
        onOpenSession={vi.fn()}
        onRestart={vi.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('lists only detached sessions, reopens on click and restarts stopped ones', async () => {
    const user = userEvent.setup();
    const onOpenSession = vi.fn();
    const onRestart = vi.fn();
    const sessions: Session[] = [
      makeSession({ id: 's1', name: 'OpenSess', status: 'open', view: 'open', order: 1 }),
      makeSession({ id: 's2', name: 'DetachedSess', status: 'detached', view: 'detached', order: 2 }),
      makeSession({ id: 's3', name: 'StoppedSess', status: 'stopped', view: 'detached', order: 3 }),
    ];

    render(
      <DetachedMenu
        sessions={sessions}
        unread={() => false}
        onOpenSession={onOpenSession}
        onRestart={onRestart}
      />,
    );

    const toggle = screen.getByRole('button', { name: 'Detached (2)' });
    expect(screen.queryByRole('region', { name: 'Detached sessions' })).not.toBeInTheDocument();

    await user.click(toggle);
    const menu = screen.getByRole('region', { name: 'Detached sessions' });
    expect(within(menu).queryByText('OpenSess')).not.toBeInTheDocument();
    expect(within(menu).queryByRole('button', { name: 'Restart DetachedSess' })).not.toBeInTheDocument();

    await user.click(within(menu).getByRole('button', { name: 'Restart StoppedSess' }));
    expect(onRestart).toHaveBeenCalledWith('s3');
    expect(onOpenSession).not.toHaveBeenCalled();

    await user.click(within(menu).getByText('DetachedSess'));
    expect(onOpenSession).toHaveBeenCalledWith('s2');
    expect(screen.queryByRole('region', { name: 'Detached sessions' })).not.toBeInTheDocument();
  });

  it('sorts by order, shows short cwd and model, and marks unread running sessions', async () => {
    const user = userEvent.setup();
    const sessions: Session[] = [
      makeSession({
        id: 's2',
        name: 'Second',
        status: 'detached',
        view: 'detached',
        order: 2,
        cwd: '/workspace/projects/beta/app',
        model: 'gemini',
      }),
      makeSession({ id: 's1', name: 'First', status: 'detached', view: 'detached', order: 1 }),
      makeSession({ id: 's3', name: 'Dead', status: 'stopped', view: 'detached', order: 3 }),
    ];

    const { container } = render(
      <DetachedMenu
        sessions={sessions}
        unread={(id) => id === 's2' || id === 's3'}
        onOpenSession={vi.fn()}
        onRestart={vi.fn()}
      />,
    );

    const toggle = screen.getByRole('button', { name: 'Detached (3), waiting for input' });
    expect(toggle.querySelector('[data-unread="true"]')).not.toBeNull();

    await user.click(toggle);
    const items = within(screen.getByRole('region', { name: 'Detached sessions' })).getAllByRole(
      'listitem',
    );
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining('First'),
      expect.stringContaining('Second'),
      expect.stringContaining('Dead'),
    ]);
    expect(items[1]).toHaveTextContent('…/beta/app · gemini');
    expect(within(items[1]!).getByLabelText('Unread activity')).toBeInTheDocument();
    expect(within(items[2]!).getByLabelText('Stopped')).toBeInTheDocument();
    expect(within(items[0]!).getByLabelText('Running')).toBeInTheDocument();
    expect(container.querySelectorAll('li [data-unread="true"]')).toHaveLength(1);
  });

  it('reopens via keyboard and restarts via keyboard without reopening', async () => {
    const user = userEvent.setup();
    const onOpenSession = vi.fn();
    const onRestart = vi.fn();
    render(
      <DetachedMenu
        sessions={[
          makeSession({ id: 's3', name: 'Dead', status: 'stopped', view: 'detached', order: 1 }),
        ]}
        unread={() => false}
        onOpenSession={onOpenSession}
        onRestart={onRestart}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Detached (1)' }));
    screen.getByRole('button', { name: 'Restart Dead' }).focus();
    await user.keyboard(' ');
    await user.keyboard('{Enter}');
    expect(onRestart).toHaveBeenCalledTimes(2);
    expect(onOpenSession).not.toHaveBeenCalled();

    screen.getByText('Dead').closest('button')!.focus();
    await user.keyboard('{Enter}');
    expect(onOpenSession).toHaveBeenCalledWith('s3');
  });

  it('resets to closed when detached sessions disappear and come back', async () => {
    const user = userEvent.setup();
    const detached = makeSession({ id: 's2', status: 'detached', view: 'detached' });
    const props = { unread: () => false, onOpenSession: vi.fn(), onRestart: vi.fn() };
    const { rerender } = render(<DetachedMenu sessions={[detached]} {...props} />);

    await user.click(screen.getByRole('button', { name: 'Detached (1)' }));
    expect(screen.getByRole('region', { name: 'Detached sessions' })).toBeInTheDocument();

    rerender(<DetachedMenu sessions={[{ ...detached, view: 'open' }]} {...props} />);
    expect(screen.queryByRole('button', { name: /^Detached/ })).not.toBeInTheDocument();

    rerender(<DetachedMenu sessions={[detached]} {...props} />);
    expect(screen.getByRole('button', { name: 'Detached (1)' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByRole('region', { name: 'Detached sessions' })).not.toBeInTheDocument();
  });

  it('closes on Escape and on outside click', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <span>outside</span>
        <DetachedMenu
          sessions={[makeSession({ id: 's2', status: 'detached', view: 'detached' })]}
          unread={() => false}
          onOpenSession={vi.fn()}
          onRestart={vi.fn()}
        />
      </div>,
    );

    await user.click(screen.getByRole('button', { name: 'Detached (1)' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Detached sessions' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Detached (1)' }));
    await user.click(screen.getByText('outside'));
    expect(screen.queryByRole('region', { name: 'Detached sessions' })).not.toBeInTheDocument();
  });
});
