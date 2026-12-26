import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusDot } from '../src/components/StatusDot';

describe('StatusDot', () => {
  it('renders stopped state', () => {
    render(<StatusDot stopped={true} workState="waiting" unread={true} />);
    const dot = screen.getByLabelText('Stopped');
    expect(dot).toHaveAttribute('data-status', 'stopped');
    expect(dot).toHaveAttribute('title', 'Session stopped');
    expect(dot.className).toContain('bg-zinc-500');
    expect(dot.className).toContain('h-2 w-2');
  });

  it('renders waiting state with blinking amber', () => {
    render(<StatusDot stopped={false} workState="waiting" unread={false} />);
    const dot = screen.getByLabelText('Waiting for input');
    expect(dot).toHaveAttribute('data-status', 'waiting');
    expect(dot).toHaveAttribute('title', 'Waiting for your decision');
    expect(dot.className).toContain('bg-amber-400');
    expect(dot.className).toContain('animate-unread');
  });

  it('renders error state', () => {
    render(<StatusDot stopped={false} workState="error" unread={false} />);
    const dot = screen.getByLabelText('Error');
    expect(dot).toHaveAttribute('data-status', 'error');
    expect(dot).toHaveAttribute('title', 'Ended with error');
    expect(dot.className).toContain('bg-rose-500');
  });

  it('renders done state', () => {
    render(<StatusDot stopped={false} workState="done" unread={false} />);
    const dot = screen.getByLabelText('Done');
    expect(dot).toHaveAttribute('data-status', 'done');
    expect(dot).toHaveAttribute('title', 'Task finished');
    expect(dot.className).toContain('bg-sky-400');
  });

  it('renders working state with gentle pulse', () => {
    render(<StatusDot stopped={false} workState="working" unread={false} />);
    const dot = screen.getByLabelText('Working');
    expect(dot).toHaveAttribute('data-status', 'working');
    expect(dot).toHaveAttribute('title', 'Agent working');
    expect(dot.className).toContain('bg-emerald-400');
    expect(dot.className).toContain('animate-working');
  });

  it('renders idle state', () => {
    render(<StatusDot stopped={false} workState="idle" unread={false} />);
    const dot = screen.getByLabelText('Ready');
    expect(dot).toHaveAttribute('data-status', 'idle');
    expect(dot).toHaveAttribute('title', 'Ready');
    expect(dot.className).toContain('bg-emerald-500');
  });

  it('renders fallback unread state when workState is undefined', () => {
    render(<StatusDot stopped={false} unread={true} size="sm" />);
    const dot = screen.getByLabelText('Unread activity');
    expect(dot).toHaveAttribute('data-unread', 'true');
    expect(dot).toHaveAttribute('title', 'Unread activity');
    expect(dot.className).toContain('bg-amber-400');
    expect(dot.className).toContain('animate-unread');
    expect(dot.className).toContain('h-1.5 w-1.5');
  });

  it('renders fallback running state when workState is undefined and not unread', () => {
    render(<StatusDot stopped={false} unread={false} />);
    const dot = screen.getByLabelText('Running');
    expect(dot).toHaveAttribute('title', 'Running');
    expect(dot.className).toContain('bg-emerald-500');
  });
});
