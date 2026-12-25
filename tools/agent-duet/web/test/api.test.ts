import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, api, parseApiError } from '../src/api';

describe('parseApiError', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('preserves code, message, retryAfter, and conflicts from JSON payload', () => {
    const err = parseApiError(
      409,
      JSON.stringify({
        error: 'exists',
        message: 'File(s) already exist',
        conflicts: ['a.txt', 'b.txt'],
        retryAfter: 5,
      }),
      '30',
    );

    expect(err).toBeInstanceOf(ApiRequestError);
    expect(err.status).toBe(409);
    expect(err.code).toBe('exists');
    expect(err.message).toBe('File(s) already exist');
    expect(err.conflicts).toEqual(['a.txt', 'b.txt']);
    expect(err.retryAfter).toBe(5);
  });

  it('falls back to Retry-After header and raw text when body is not JSON', () => {
    const err = parseApiError(429, 'Too many requests', '12');

    expect(err.status).toBe(429);
    expect(err.code).toBe('request_failed');
    expect(err.message).toBe('Too many requests');
    expect(err.retryAfter).toBe(12);
    expect(err.conflicts).toBeUndefined();
  });
});

describe('api 401 auth:required dispatch', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('dispatches auth:required on 401 for protected requests, but suppresses it for getMe/login', async () => {
    const listener = vi.fn();
    window.addEventListener('auth:required', listener);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      new Response(
        JSON.stringify({ error: 'unauthorized', message: 'Authentication required' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    try {
      await expect(api.getMe()).rejects.toMatchObject({ status: 401 });
      await expect(api.login('wrong')).rejects.toMatchObject({ status: 401 });
      expect(listener).not.toHaveBeenCalled();

      await expect(api.listSessions()).rejects.toMatchObject({ status: 401 });
      expect(listener).toHaveBeenCalledTimes(1);
      expect(fetchSpy).toHaveBeenCalledTimes(3);
    } finally {
      window.removeEventListener('auth:required', listener);
    }
  });
});
