import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MobileKeyBar } from '../src/components/MobileKeyBar';

describe('MobileKeyBar', () => {
  it('emits expected sequences for each virtual key', async () => {
    const user = userEvent.setup();
    const onSendInput = vi.fn();

    render(
      <MobileKeyBar
        ctrlLatched={false}
        onToggleCtrl={vi.fn()}
        onConsumeCtrl={vi.fn()}
        onSendInput={onSendInput}
        forceVisible
      />,
    );

    const expected: Array<[string, string]> = [
      ['Escape', '\x1b'],
      ['Tab', '\t'],
      ['Arrow Up', '\x1b[A'],
      ['Arrow Down', '\x1b[B'],
      ['Arrow Left', '\x1b[D'],
      ['Arrow Right', '\x1b[C'],
      ['Ctrl+C', '\x03'],
      ['Slash', '/'],
      ['Enter', '\r'],
    ];

    for (const [label, seq] of expected) {
      await user.click(screen.getByRole('button', { name: label }));
      expect(onSendInput).toHaveBeenLastCalledWith(seq);
    }
  });

  it('prevents default on pointerDown so terminal focus is preserved', () => {
    render(
      <MobileKeyBar
        ctrlLatched={false}
        onToggleCtrl={vi.fn()}
        onConsumeCtrl={vi.fn()}
        onSendInput={vi.fn()}
        forceVisible
      />,
    );

    const escButton = screen.getByRole('button', { name: 'Escape' });
    const event = new Event('pointerdown', { bubbles: true, cancelable: true });
    fireEvent(escButton, event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('consumes Ctrl latch when sending a virtual key without transforming the sequence', async () => {
    const user = userEvent.setup();
    const onSendInput = vi.fn();
    const onConsumeCtrl = vi.fn();

    render(
      <MobileKeyBar
        ctrlLatched={true}
        onToggleCtrl={vi.fn()}
        onConsumeCtrl={onConsumeCtrl}
        onSendInput={onSendInput}
        forceVisible
      />,
    );

    const ctrlBtn = screen.getByRole('button', { name: 'Ctrl' });
    expect(ctrlBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Escape' }));
    expect(onConsumeCtrl).toHaveBeenCalledTimes(1);
    expect(onSendInput).toHaveBeenCalledWith('\x1b');

    await user.click(screen.getByRole('button', { name: 'Slash' }));
    expect(onSendInput).toHaveBeenLastCalledWith('/');
  });
});
