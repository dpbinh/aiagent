import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { DirEntry, DirListing, SessionMeta } from '@agy-web/shared';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from './config.js';
import { HttpError, mapPathError } from './http-error.js';
import { SESSION_ID_PARAM_SCHEMA } from './ids.js';
import {
  isInsideRoot,
  PathError,
  resolveExisting,
  resolveNew,
  toRelative,
} from './path-guard.js';
import type { SessionStore } from './store.js';

export interface FilesRoutesDeps {
  config: Pick<AppConfig, 'workspaceRoot'>;
  store: SessionStore;
}

function getErrnoCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return undefined;
}

function requireSession(store: SessionStore, id: string): SessionMeta {
  const meta = store.get(id);
  if (!meta) {
    throw new HttpError(404, 'not_found', `Session not found: ${id}`);
  }
  return meta;
}

function sanitizeUploadFilename(rawName: string): string {
  if (typeof rawName !== 'string' || rawName.includes('\0')) {
    throw new HttpError(400, 'invalid_filename', 'Filename contains invalid characters');
  }
  const normalized = rawName.replace(/\\/g, '/');
  const base = path.posix.basename(normalized);
  if (!base || base === '.' || base === '..') {
    throw new HttpError(400, 'invalid_filename', `Invalid filename: "${rawName}"`);
  }
  if (Buffer.byteLength(base, 'utf8') > 255) {
    throw new HttpError(400, 'invalid_filename', 'Filename exceeds 255 bytes');
  }
  return base;
}

function encodeRfc5987(filename: string): string {
  return encodeURIComponent(filename).replace(
    /['()*!]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

async function resolveSessionTarget(
  workspaceRoot: string,
  sessionCwd: string,
  relToCwd: string,
): Promise<{
  workspaceRootReal: string;
  cwdReal: string;
  targetReal: string;
}> {
  if (typeof relToCwd !== 'string' || relToCwd.includes('\0')) {
    throw new HttpError(400, 'invalid_path', 'Path must be a string without NUL bytes');
  }

  const workspaceRootReal = await fs.realpath(workspaceRoot);
  try {
    const cwdRel = toRelative(workspaceRoot, sessionCwd, workspaceRootReal);
    const cwdReal = await resolveExisting(workspaceRoot, cwdRel, workspaceRootReal);
    const candidate = path.resolve(cwdReal, relToCwd);
    const relToRoot = path.relative(workspaceRootReal, candidate);
    const targetReal = await resolveExisting(workspaceRoot, relToRoot, workspaceRootReal);
    return { workspaceRootReal, cwdReal, targetReal };
  } catch (err) {
    if (err instanceof PathError) throw mapPathError(err);
    throw err;
  }
}

export function registerFilesRoutes(app: FastifyInstance, deps: FilesRoutesDeps): void {
  const { config, store } = deps;

  app.get<{
    Params: { id: string };
    Querystring: { path?: string };
  }>(
    '/api/sessions/:id/files',
    {
      schema: {
        params: SESSION_ID_PARAM_SCHEMA,
        querystring: {
          type: 'object',
          properties: {
            path: { type: 'string' },
          },
        },
      },
    },
    async (request, reply) => {
      const meta = requireSession(store, request.params.id);
      const resolved = await resolveSessionTarget(
        config.workspaceRoot,
        meta.cwd,
        request.query.path ?? '.',
      );

      const dirStat = await fs.stat(resolved.targetReal);
      if (!dirStat.isDirectory()) {
        throw new HttpError(400, 'not_a_directory', 'Target path is not a directory');
      }

      const names = await fs.readdir(resolved.targetReal);
      const entries: DirEntry[] = [];

      for (const name of names) {
        const fullPath = path.join(resolved.targetReal, name);
        let lstat;
        try {
          lstat = await fs.lstat(fullPath);
        } catch {
          continue;
        }

        if (lstat.isDirectory()) {
          entries.push({
            name,
            type: 'dir',
            size: lstat.size,
            mtime: lstat.mtime.toISOString(),
          });
        } else if (lstat.isFile()) {
          entries.push({
            name,
            type: 'file',
            size: lstat.size,
            mtime: lstat.mtime.toISOString(),
          });
        } else if (lstat.isSymbolicLink()) {
          let entry: DirEntry = {
            name,
            type: 'symlink',
            size: lstat.size,
            mtime: lstat.mtime.toISOString(),
          };
          try {
            const realTarget = await fs.realpath(fullPath);
            if (isInsideRoot(realTarget, resolved.workspaceRootReal)) {
              const targetStat = await fs.stat(realTarget);
              entry = {
                name,
                type: targetStat.isDirectory()
                  ? 'dir'
                  : targetStat.isFile()
                    ? 'file'
                    : 'symlink',
                size: targetStat.size,
                mtime: targetStat.mtime.toISOString(),
              };
            }
          } catch {
            // Keep type: 'symlink' with lstat metadata if broken or escaping
          }
          entries.push(entry);
        }
      }

      entries.sort((a, b) => {
        const aIsDir = a.type === 'dir' ? 0 : 1;
        const bIsDir = b.type === 'dir' ? 0 : 1;
        if (aIsDir !== bIsDir) return aIsDir - bIsDir;
        return a.name.localeCompare(b.name);
      });

      const listing: DirListing = {
        path: path.relative(resolved.cwdReal, resolved.targetReal),
        atRoot: resolved.targetReal === resolved.workspaceRootReal,
        entries,
      };
      return reply.code(200).send(listing);
    },
  );

  app.post<{
    Params: { id: string };
    Querystring: { path?: string; overwrite?: string };
  }>(
    '/api/sessions/:id/files/upload',
    {
      schema: {
        params: SESSION_ID_PARAM_SCHEMA,
        querystring: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            overwrite: { type: 'string' },
          },
        },
      },
    },
    async (request, reply) => {
      const meta = requireSession(store, request.params.id);
      const resolved = await resolveSessionTarget(
        config.workspaceRoot,
        meta.cwd,
        request.query.path ?? '.',
      );

      const dirStat = await fs.stat(resolved.targetReal);
      if (!dirStat.isDirectory()) {
        throw new HttpError(400, 'not_a_directory', 'Target upload path is not a directory');
      }

      const overwrite =
        request.query.overwrite === '1' || request.query.overwrite === 'true';
      const dirRelToRoot = path.relative(resolved.workspaceRootReal, resolved.targetReal);

      interface StagedUpload {
        name: string;
        tmpPath: string;
        target: string;
      }

      const staged: StagedUpload[] = [];
      const conflicts: string[] = [];
      const seenNames = new Set<string>();
      const activeTmpPaths = new Set<string>();
      const committedTargets: string[] = [];

      const cleanupAllTmp = async () => {
        await Promise.all(
          [...activeTmpPaths].map((tmp) => fs.unlink(tmp).catch(() => {})),
        );
        activeTmpPaths.clear();
      };

      try {
        for await (const part of request.parts()) {
          if (part.type !== 'file') {
            continue;
          }
          if (conflicts.length > 0) {
            part.file.resume();
            continue;
          }

          let name: string;
          try {
            name = sanitizeUploadFilename(part.filename);
          } catch (err) {
            part.file.resume();
            throw err;
          }

          const relTarget = dirRelToRoot ? path.join(dirRelToRoot, name) : name;

          let target: string;
          try {
            target = await resolveNew(config.workspaceRoot, relTarget, {
              rootReal: resolved.workspaceRootReal,
            });
          } catch (err) {
            part.file.resume();
            if (err instanceof PathError) throw mapPathError(err);
            throw err;
          }

          let targetExists = false;
          try {
            const existingLstat = await fs.lstat(target);
            if (existingLstat.isDirectory()) {
              part.file.resume();
              throw new HttpError(
                409,
                'exists',
                `Cannot overwrite directory: ${name}`,
                { conflicts: [name] },
              );
            }
            targetExists = true;
          } catch (err) {
            if (err instanceof HttpError) throw err;
            if (getErrnoCode(err) !== 'ENOENT') {
              part.file.resume();
              throw err;
            }
          }

          if (!overwrite && (targetExists || seenNames.has(name))) {
            conflicts.push(name);
            part.file.resume();
            continue;
          }
          seenNames.add(name);

          const tmpPath = path.join(
            resolved.targetReal,
            `.agyweb-upload-${process.pid}-${crypto.randomUUID()}.tmp`,
          );
          activeTmpPaths.add(tmpPath);

          await pipeline(
            part.file,
            fsSync.createWriteStream(tmpPath, { flags: 'wx', mode: 0o644 }),
          );

          if (part.file.truncated) {
            throw new HttpError(
              413,
              'file_too_large',
              `File "${name}" exceeds the maximum upload size`,
            );
          }

          staged.push({ name, tmpPath, target });
        }

        if (conflicts.length > 0) {
          throw new HttpError(
            409,
            'exists',
            `File(s) already exist: ${conflicts.join(', ')}`,
            { conflicts },
          );
        }

        for (const item of staged) {
          if (overwrite) {
            await fs.rename(item.tmpPath, item.target);
            activeTmpPaths.delete(item.tmpPath);
          } else {
            try {
              await fs.link(item.tmpPath, item.target);
            } catch (err) {
              if (getErrnoCode(err) === 'EEXIST') {
                throw new HttpError(
                  409,
                  'exists',
                  `File(s) already exist: ${item.name}`,
                  { conflicts: [item.name] },
                );
              }
              throw err;
            }
            committedTargets.push(item.target);
            await fs.unlink(item.tmpPath);
            activeTmpPaths.delete(item.tmpPath);
          }
        }

        return reply.code(200).send({
          uploaded: staged.map((item) => item.name),
        });
      } catch (err) {
        if (committedTargets.length > 0) {
          await Promise.all(
            committedTargets.map((target) => fs.unlink(target).catch(() => {})),
          );
        }
        throw err;
      } finally {
        await cleanupAllTmp();
      }
    },
  );

  app.get<{
    Params: { id: string };
    Querystring: { path?: string };
  }>(
    '/api/sessions/:id/files/download',
    {
      schema: {
        params: SESSION_ID_PARAM_SCHEMA,
        querystring: {
          type: 'object',
          properties: {
            path: { type: 'string' },
          },
        },
      },
    },
    async (request, reply) => {
      const meta = requireSession(store, request.params.id);

      const relPath = request.query.path;
      if (!relPath) {
        throw new HttpError(400, 'invalid_path', 'Query parameter "path" is required');
      }

      const resolved = await resolveSessionTarget(config.workspaceRoot, meta.cwd, relPath);

      const st = await fs.stat(resolved.targetReal);
      if (!st.isFile()) {
        throw new HttpError(400, 'not_a_file', 'Target path is not a regular file');
      }

      const filename = path.basename(resolved.targetReal);
      reply.header('Content-Type', 'application/octet-stream');
      reply.header(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeRfc5987(filename)}`,
      );
      reply.header('Content-Length', st.size);

      return reply.send(fsSync.createReadStream(resolved.targetReal));
    },
  );
}
