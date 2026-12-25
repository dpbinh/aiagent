import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

export type PathErrorCode =
  | 'invalid_path'
  | 'outside_workspace'
  | 'not_found'
  | 'already_exists';

export class PathError extends Error {
  readonly code: PathErrorCode;

  constructor(code: PathErrorCode, message: string) {
    super(message);
    this.name = 'PathError';
    this.code = code;
  }
}

export function isInsideRoot(candidate: string, root: string): boolean {
  if (root === path.sep) {
    return candidate.startsWith(path.sep);
  }
  return candidate === root || candidate.startsWith(root + path.sep);
}

function assertNoNul(value: string): void {
  if (typeof value !== 'string' || value.includes('\0')) {
    throw new PathError('invalid_path', 'Path must be a string without NUL bytes');
  }
}

/**
 * Resolves an existing path inside `root`, following symlinks and verifying the
 * realpath stays contained within `realpath(root)`.
 */
export async function resolveExisting(
  root: string,
  rel: string,
  rootReal?: string,
): Promise<string> {
  assertNoNul(rel);

  const resolvedRootReal = rootReal ?? (await fs.realpath(root));
  const rootAbs = path.resolve(root);
  const candidate = path.resolve(resolvedRootReal, rel);

  if (!isInsideRoot(candidate, resolvedRootReal) && !isInsideRoot(candidate, rootAbs)) {
    throw new PathError('outside_workspace', `Path is outside workspace root: ${rel}`);
  }

  let real: string;
  try {
    real = await fs.realpath(candidate);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw new PathError('not_found', `Path does not exist: ${rel}`);
    }
    throw err;
  }

  if (!isInsideRoot(real, resolvedRootReal)) {
    throw new PathError('outside_workspace', `Resolved path escapes workspace root: ${rel}`);
  }

  return real;
}

export interface ResolveNewOptions {
  mustNotExist?: boolean;
  rootReal?: string;
}

/**
 * Resolves a target path for creation inside `root`.
 * Realpaths the parent directory via `resolveExisting`, validates the basename,
 * and optionally ensures the target does not already exist.
 */
export async function resolveNew(
  root: string,
  rel: string,
  options: ResolveNewOptions = {},
): Promise<string> {
  assertNoNul(rel);
  if (
    rel.length === 0 ||
    rel === '.' ||
    rel === '..' ||
    rel.endsWith('/') ||
    rel.endsWith('\\')
  ) {
    throw new PathError('invalid_path', `Invalid target path: ${rel}`);
  }

  const rootReal = options.rootReal ?? (await fs.realpath(root));
  const rootAbs = path.resolve(root);
  const candidate = path.resolve(rootReal, rel);

  if (!isInsideRoot(candidate, rootReal) && !isInsideRoot(candidate, rootAbs)) {
    throw new PathError('outside_workspace', `Path is outside workspace root: ${rel}`);
  }

  const base = path.basename(rel);
  if (
    !base ||
    base === '.' ||
    base === '..' ||
    base.includes('/') ||
    base.includes('\\') ||
    base.includes('\0')
  ) {
    throw new PathError('invalid_path', `Invalid filename: ${base}`);
  }
  if (Buffer.byteLength(base, 'utf8') > 255) {
    throw new PathError('invalid_path', 'Filename exceeds 255 bytes');
  }

  const parentRel = path.dirname(rel);
  const parentReal = await resolveExisting(root, parentRel, rootReal);
  const parentStat = await fs.stat(parentReal);
  if (!parentStat.isDirectory()) {
    throw new PathError('invalid_path', `Parent is not a directory: ${parentRel}`);
  }

  const target = path.join(parentReal, base);

  try {
    const targetLstat = await fs.lstat(target);
    if (options.mustNotExist) {
      throw new PathError('already_exists', `Target already exists: ${rel}`);
    }
    if (targetLstat.isSymbolicLink()) {
      let realTarget: string;
      try {
        realTarget = await fs.realpath(target);
      } catch {
        throw new PathError('outside_workspace', `Refusing dangling symlink target: ${rel}`);
      }
      if (!isInsideRoot(realTarget, rootReal)) {
        throw new PathError('outside_workspace', `Symlink target escapes workspace root: ${rel}`);
      }
    }
  } catch (err) {
    if (err instanceof PathError) throw err;
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }

  return target;
}

/**
 * Converts an absolute path inside `root` into a workspace-relative path.
 */
export function toRelative(root: string, abs: string, rootReal?: string): string {
  assertNoNul(abs);
  const resolvedRootReal = rootReal ?? fsSync.realpathSync(root);
  const rootAbs = path.resolve(root);
  const resolvedAbs = path.resolve(abs);

  if (isInsideRoot(resolvedAbs, resolvedRootReal)) {
    return path.relative(resolvedRootReal, resolvedAbs);
  }
  if (isInsideRoot(resolvedAbs, rootAbs)) {
    return path.relative(rootAbs, resolvedAbs);
  }
  throw new PathError('outside_workspace', `Path is outside workspace root: ${abs}`);
}
