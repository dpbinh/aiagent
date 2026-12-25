import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, api } from '../src/api';
import { Login } from '../src/components/Login';

describe('Login', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('submits password and calls onSuccess', async () => {
    const user = userEvent.setup();
    const onSuccess = vi.fn();
    const loginSpy = vi.spyOn(api, 'login').mockResolvedValueOnce(undefined);

    render(<Login onSuccess={onSuccess} />);

    const submit = screen.getByRole('button', { name: 'Sign in' });
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText('Password'), 'secret-pw');
    expect(submit).toBeEnabled();
    await user.click(submit);

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(loginSpy).toHaveBeenCalledWith('secret-pw');
  });

  it('displays Invalid password on 401 error', async () => {
    const user = userEvent.setup();
    const onSuccess = vi.fn();
    vi.spyOn(api, 'login').mockRejectedValueOnce(
      new ApiRequestError(401, 'invalid_credentials', 'Invalid password'),
    );

    render(<Login onSuccess={onSuccess} />);
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Invalid password');
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('displays retry-after minutes message on 429 rate limit error', async () => {
    const user = userEvent.setup();
    const onSuccess = vi.fn();
    vi.spyOn(api, 'login').mockRejectedValueOnce(
      new ApiRequestError(429, 'rate_limited', 'Too many login attempts', 125),
    );

    render(<Login onSuccess={onSuccess} />);
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Too many attempts, retry in 3 min');
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
