export const SESSION_ID_LENGTH = 10;
export const SESSION_ID_PATTERN = '^[a-z0-9]{10}$';
export const SESSION_ID_RE = /^[a-z0-9]{10}$/;

export const SESSION_ID_PARAM_SCHEMA = {
  type: 'object',
  required: ['id'],
  properties: {
    id: { type: 'string', pattern: SESSION_ID_PATTERN },
  },
} as const;

export function isValidSessionId(id: string): boolean {
  return SESSION_ID_RE.test(id);
}
