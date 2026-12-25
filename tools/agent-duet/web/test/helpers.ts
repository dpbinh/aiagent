import type { Session } from '@agy-web/shared';

export function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: 'sess123456',
    name: 'alpha',
    cwd: '/workspace/alpha',
    mode: 'default',
    view: 'open',
    status: 'open',
    order: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    lastStartedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
