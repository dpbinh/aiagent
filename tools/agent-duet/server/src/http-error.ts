import type { ApiError } from '@agy-web/shared';
import type { PathError } from './path-guard.js';

export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly extra?: Partial<Omit<ApiError, 'error' | 'message'>>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    extra?: Partial<Omit<ApiError, 'error' | 'message'>>,
  ) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
    this.extra = extra;
  }

  toApiError(): ApiError {
    return {
      error: this.code,
      message: this.message,
      ...(this.extra ?? {}),
    };
  }
}

export function mapPathError(err: PathError): HttpError {
  switch (err.code) {
    case 'outside_workspace':
      return new HttpError(403, 'outside_workspace', err.message);
    case 'not_found':
      return new HttpError(404, 'not_found', err.message);
    case 'already_exists':
      return new HttpError(409, 'already_exists', err.message);
    case 'invalid_path':
      return new HttpError(400, 'invalid_path', err.message);
  }
}
