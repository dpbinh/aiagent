import fs from 'node:fs/promises';
import path from 'node:path';
import type { CreateSessionRequest, DirEntry, DirListing } from '@agy-web/shared';
import type { FastifyInstance } from 'fastify';
import { childEnv } from './child-env.js';
import type { AppConfig } from './config.js';
import { ExecError, run } from './exec.js';
import { HttpError, mapPathError } from './http-error.js';
import { PathError, resolveExisting, resolveNew, toRelative } from './path-guard.js';

const DEFAULT_GIT_URL_RE = /^(https:\/\/|ssh:\/\/|git@)[^\s]+$/;
const GIT_CLONE_TIMEOUT_MS = 10 * 60 * 1000;

export function defaultValidateGitUrl(url: string): boolean {
  return DEFAULT_GIT_URL_RE.test(url) && !url.includes('\0');
}

export function redactGitStderr(stderr: string): string {
  let clean = stderr
    .replace(/([a-z][a-z0-9+.-]*:\/\/)([^:@\s/]+):([^@\s/]+)@/gi, '$1***:***@')
    .replace(/([a-z][a-z0-9+.-]*:\/\/)([^:@\s/]+)@/gi, '$1***@')
    .replace(/\b(Authorization:\s*(?:Basic|Bearer)\s+)\S+/gi, '$1***')
    .replace(/\b(gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)\b/g, '***');

  for (const envKey of ['GH_TOKEN', 'GITHUB_TOKEN']) {
    const token = process.env[envKey];
    if (token && token.length > 0) {
      clean = clean.split(token).join('***');
    }
  }

  clean = clean.trim();
  if (clean.length > 1000) {
    clean = clean.slice(0, 1000) + '...';
  }
  return clean;
}

export interface PrepareCwdDeps {
  validateGitUrl?: (url: string) => boolean;
  signal?: AbortSignal;
}

export async function prepareCwd(
  cfg: Pick<AppConfig, 'workspaceRoot'>,
  req: CreateSessionRequest,
  deps: PrepareCwdDeps = {},
): Promise<string> {
  const validateGitUrl = deps.validateGitUrl ?? defaultValidateGitUrl;

  if (req.dirMode === 'existing') {
    let resolved: string;
    try {
      resolved = await resolveExisting(cfg.workspaceRoot, req.path);
    } catch (err) {
      if (err instanceof PathError) throw mapPathError(err);
      throw err;
    }

    const stat = await fs.stat(resolved);
    if (!stat.isDirectory()) {
      throw new HttpError(422, 'not_a_directory', `Path is not a directory: ${req.path}`);
    }
    return resolved;
  }

  if (req.dirMode === 'new') {
    let target: string;
    try {
      target = await resolveNew(cfg.workspaceRoot, req.path, { mustNotExist: true });
    } catch (err) {
      if (err instanceof PathError) throw mapPathError(err);
      throw err;
    }
    await fs.mkdir(target, { recursive: true });
    return target;
  }

  if (req.dirMode === 'clone') {
    const gitUrl = req.gitUrl?.trim() ?? '';
    if (!gitUrl || !validateGitUrl(gitUrl)) {
      throw new HttpError(
        400,
        'invalid_git_url',
        'gitUrl must start with https://, ssh://, or git@ and contain no whitespace',
      );
    }

    let target: string;
    try {
      target = await resolveNew(cfg.workspaceRoot, req.path, { mustNotExist: true });
    } catch (err) {
      if (err instanceof PathError) throw mapPathError(err);
      throw err;
    }

    if (deps.signal?.aborted) {
      throw new HttpError(499, 'clone_aborted', 'git clone aborted');
    }

    try {
      await run('git', ['clone', '--', gitUrl, target], {
        timeoutMs: GIT_CLONE_TIMEOUT_MS,
        signal: deps.signal,
        env: childEnv({
          GIT_TERMINAL_PROMPT: '0',
        }),
      });
    } catch (err) {
      await fs.rm(target, { recursive: true, force: true }).catch(() => {});
      if (deps.signal?.aborted || (err instanceof ExecError && err.aborted)) {
        throw new HttpError(499, 'clone_aborted', 'git clone aborted');
      }
      const rawStderr = err instanceof ExecError ? err.stderr : String(err);
      const redacted = redactGitStderr(rawStderr);
      throw new HttpError(
        422,
        'clone_failed',
        redacted ? `git clone failed: ${redacted}` : 'git clone failed',
      );
    }

    if (deps.signal?.aborted) {
      await fs.rm(target, { recursive: true, force: true }).catch(() => {});
      throw new HttpError(499, 'clone_aborted', 'git clone aborted');
    }

    return target;
  }

  throw new HttpError(400, 'invalid_dir_mode', `Invalid dirMode: ${String(req.dirMode)}`);
}

export function registerDirsRoutes(
  app: FastifyInstance,
  cfg: Pick<AppConfig, 'workspaceRoot'>,
): void {
  app.get<{ Querystring: { path?: string; hidden?: string } }>(
    '/api/dirs',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            hidden: { type: 'string' },
          },
        },
      },
    },
    async (request, reply) => {
      const rel = request.query.path ?? '';
      const showHidden = request.query.hidden === '1' || request.query.hidden === 'true';

      const rootReal = await fs.realpath(cfg.workspaceRoot);
      const resolved = await resolveExisting(cfg.workspaceRoot, rel, rootReal);

      const dirStat = await fs.stat(resolved);
      if (!dirStat.isDirectory()) {
        throw new HttpError(400, 'not_a_directory', `Path is not a directory: ${rel}`);
      }

      const relDir = toRelative(cfg.workspaceRoot, resolved, rootReal);
      const dirents = await fs.readdir(resolved, { withFileTypes: true });
      const entries: DirEntry[] = [];

      for (const dirent of dirents) {
        if (!showHidden && dirent.name.startsWith('.')) {
          continue;
        }

        const fullPath = path.join(resolved, dirent.name);
        if (dirent.isDirectory()) {
          const st = await fs.stat(fullPath).catch(() => undefined);
          if (!st) continue;
          entries.push({
            name: dirent.name,
            type: 'dir',
            size: st.size,
            mtime: st.mtime.toISOString(),
          });
        } else if (dirent.isSymbolicLink()) {
          const entryRel = relDir ? path.join(relDir, dirent.name) : dirent.name;
          try {
            const target = await resolveExisting(cfg.workspaceRoot, entryRel, rootReal);
            const st = await fs.stat(target);
            if (!st.isDirectory()) continue;
            entries.push({
              name: dirent.name,
              type: 'symlink',
              size: st.size,
              mtime: st.mtime.toISOString(),
            });
          } catch {
            // Skip broken or escaping symlinks
          }
        }
      }

      entries.sort((a, b) => a.name.localeCompare(b.name));

      const listing: DirListing = {
        path: relDir,
        entries,
      };
      return reply.code(200).send(listing);
    },
  );
}
