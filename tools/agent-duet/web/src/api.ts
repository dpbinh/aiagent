import type {
  AgyConversation,
  AgyModel,
  ApiError,
  CreateSessionRequest,
  DirListing,
  Session,
  UpdateSessionRequest,
} from '@agy-web/shared';

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter?: number;
  readonly conflicts?: string[];

  constructor(
    status: number,
    code: string,
    message: string,
    retryAfter?: number,
    conflicts?: string[],
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    this.conflicts = conflicts;
  }
}

export interface UploadFilesOptions {
  overwrite?: boolean;
  onProgress?: (percent: number, loaded: number, total: number) => void;
}

export function notifyAuthRequired(): void {
  window.dispatchEvent(new CustomEvent('auth:required'));
}

interface RequestOptions {
  suppressAuthEvent?: boolean;
}

export function parseApiError(
  status: number,
  text: string,
  retryHeader?: string | null,
): ApiRequestError {
  let parsed: Partial<ApiError> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Partial<ApiError>;
    } catch {
      parsed = { message: text };
    }
  }

  const parsedRetryHeader =
    retryHeader && Number.isFinite(Number(retryHeader)) ? Number(retryHeader) : undefined;
  const retryAfter = parsed.retryAfter ?? parsedRetryHeader;

  return new ApiRequestError(
    status,
    parsed.error ?? 'request_failed',
    parsed.message ?? `Request failed (${status})`,
    retryAfter,
    parsed.conflicts,
  );
}

async function requestResponse(
  method: string,
  url: string,
  body?: unknown,
  options: RequestOptions = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  let serializedBody: BodyInit | undefined;

  if (body instanceof FormData) {
    serializedBody = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(body);
  }

  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers,
    body: serializedBody,
  });

  if (res.status === 401 && !options.suppressAuthEvent) {
    notifyAuthRequired();
  }

  if (!res.ok) {
    const text = await res.text();
    throw parseApiError(res.status, text, res.headers.get('Retry-After'));
  }

  return res;
}

export async function request<T>(
  method: string,
  url: string,
  body?: unknown,
  options: RequestOptions = {},
): Promise<T> {
  const res = await requestResponse(method, url, body, options);
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

export const api = {
  getMe(): Promise<{ authenticated: boolean }> {
    return request('GET', '/api/auth/me', undefined, { suppressAuthEvent: true });
  },

  login(password: string): Promise<void> {
    return request('POST', '/api/auth/login', { password }, { suppressAuthEvent: true });
  },

  logout(): Promise<void> {
    return request('POST', '/api/auth/logout');
  },

  async listSessions(): Promise<{ sessions: Session[]; maxSessions?: number }> {
    const res = await requestResponse('GET', '/api/sessions');
    const sessions = (await res.json()) as Session[];
    const headerVal = res.headers.get('X-Max-Sessions');
    const parsedMax = headerVal ? Number(headerVal) : NaN;
    return {
      sessions,
      ...(Number.isInteger(parsedMax) && parsedMax > 0 ? { maxSessions: parsedMax } : {}),
    };
  },

  createSession(payload: CreateSessionRequest): Promise<Session> {
    return request('POST', '/api/sessions', payload);
  },

  updateSession(id: string, payload: UpdateSessionRequest): Promise<Session> {
    return request('PATCH', `/api/sessions/${encodeURIComponent(id)}`, payload);
  },

  restartSession(id: string): Promise<Session> {
    return request('POST', `/api/sessions/${encodeURIComponent(id)}/restart`);
  },

  deleteSession(id: string): Promise<void> {
    return request('DELETE', `/api/sessions/${encodeURIComponent(id)}`);
  },

  listModels(): Promise<{ models: AgyModel[]; error?: string }> {
    return request('GET', '/api/agy/models');
  },

  listConversations(): Promise<{ conversations: AgyConversation[]; error?: string }> {
    return request('GET', '/api/agy/conversations');
  },

  listDirs(relPath = '', hidden = false): Promise<DirListing> {
    const params = new URLSearchParams();
    if (relPath) params.set('path', relPath);
    if (hidden) params.set('hidden', '1');
    const qs = params.toString();
    return request('GET', `/api/dirs${qs ? `?${qs}` : ''}`);
  },

  listFiles(sessionId: string, relPath = '.'): Promise<DirListing> {
    const params = new URLSearchParams({ path: relPath });
    return request(
      'GET',
      `/api/sessions/${encodeURIComponent(sessionId)}/files?${params.toString()}`,
    );
  },

  uploadFiles(
    sessionId: string,
    files: FileList | File[],
    relPath = '.',
    optionsOrOverwrite: boolean | UploadFilesOptions = false,
  ): Promise<{ uploaded: string[] }> {
    const opts: UploadFilesOptions =
      typeof optionsOrOverwrite === 'boolean'
        ? { overwrite: optionsOrOverwrite }
        : optionsOrOverwrite;
    const form = new FormData();
    for (const file of Array.from(files)) {
      form.append('file', file);
    }
    const params = new URLSearchParams({ path: relPath });
    if (opts.overwrite) params.set('overwrite', '1');
    const url = `/api/sessions/${encodeURIComponent(sessionId)}/files/upload?${params.toString()}`;

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.withCredentials = true;

      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable || !opts.onProgress) return;
        const percent =
          event.total > 0 ? Math.min(100, Math.round((event.loaded / event.total) * 100)) : 0;
        opts.onProgress(percent, event.loaded, event.total);
      };

      xhr.onload = () => {
        if (xhr.status === 401) {
          notifyAuthRequired();
        }

        if (xhr.status >= 200 && xhr.status < 300) {
          let uploaded: string[] = [];
          if (xhr.responseText) {
            try {
              const parsed = JSON.parse(xhr.responseText) as { uploaded?: string[] };
              uploaded = parsed.uploaded ?? [];
            } catch {
              uploaded = [];
            }
          }
          resolve({ uploaded });
          return;
        }

        reject(
          parseApiError(
            xhr.status,
            xhr.responseText,
            xhr.getResponseHeader('Retry-After'),
          ),
        );
      };

      xhr.onerror = () => {
        reject(new ApiRequestError(0, 'network_error', 'Upload failed due to a network error'));
      };

      xhr.onabort = () => {
        reject(new ApiRequestError(0, 'aborted', 'Upload was aborted'));
      };

      xhr.send(form);
    });
  },

  downloadFileUrl(sessionId: string, relPath: string): string {
    const params = new URLSearchParams({ path: relPath });
    return `/api/sessions/${encodeURIComponent(sessionId)}/files/download?${params.toString()}`;
  },
};
