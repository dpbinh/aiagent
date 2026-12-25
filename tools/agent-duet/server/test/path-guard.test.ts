import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PathError, resolveExisting, resolveNew, toRelative } from '../src/path-guard.js';

describe('path-guard', () => {
  let tmpDir: string;
  let workspaceRoot: string;
  let outsideDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-path-guard-'));
    workspaceRoot = path.join(tmpDir, 'workspace');
    outsideDir = path.join(tmpDir, 'outside');
    await fs.mkdir(path.join(workspaceRoot, 'proj', 'sub'), { recursive: true });
    await fs.mkdir(outsideDir, { recursive: true });
    await fs.writeFile(path.join(workspaceRoot, 'proj', 'sub', 'file.txt'), 'hello');
    await fs.writeFile(path.join(outsideDir, 'secret.txt'), 'secret');
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  describe('resolveExisting', () => {
    it('accepts root and nested paths', async () => {
      const rootReal = await fs.realpath(workspaceRoot);
      await expect(resolveExisting(workspaceRoot, '')).resolves.toBe(rootReal);
      await expect(resolveExisting(workspaceRoot, '.')).resolves.toBe(rootReal);
      await expect(resolveExisting(workspaceRoot, 'proj/sub/file.txt')).resolves.toBe(
        path.join(rootReal, 'proj', 'sub', 'file.txt'),
      );
    });

    it('rejects parent traversal (../)', async () => {
      await expect(resolveExisting(workspaceRoot, '../outside')).rejects.toMatchObject({
        name: 'PathError',
        code: 'outside_workspace',
      });
      await expect(resolveExisting(workspaceRoot, 'proj/../../outside')).rejects.toBeInstanceOf(
        PathError,
      );
    });

    it('rejects absolute paths outside root', async () => {
      await expect(resolveExisting(workspaceRoot, outsideDir)).rejects.toMatchObject({
        code: 'outside_workspace',
      });
      await expect(resolveExisting(workspaceRoot, '/etc/nonexistent-path')).rejects.toMatchObject({
        code: 'outside_workspace',
      });
    });

    it('accepts absolute paths inside root', async () => {
      const rootReal = await fs.realpath(workspaceRoot);
      const insideAbs = path.join(workspaceRoot, 'proj', 'sub');
      await expect(resolveExisting(workspaceRoot, insideAbs)).resolves.toBe(
        path.join(rootReal, 'proj', 'sub'),
      );
    });

    it('rejects NUL bytes', async () => {
      await expect(resolveExisting(workspaceRoot, 'proj\0evil')).rejects.toMatchObject({
        code: 'invalid_path',
      });
    });

    it('rejects symlinks pointing outside root', async () => {
      const badLink = path.join(workspaceRoot, 'bad-link');
      await fs.symlink(outsideDir, badLink);

      await expect(resolveExisting(workspaceRoot, 'bad-link')).rejects.toMatchObject({
        code: 'outside_workspace',
      });
      await expect(resolveExisting(workspaceRoot, 'bad-link/secret.txt')).rejects.toMatchObject({
        code: 'outside_workspace',
      });
    });

    it('allows symlinks pointing inside root', async () => {
      const rootReal = await fs.realpath(workspaceRoot);
      const goodLink = path.join(workspaceRoot, 'good-link');
      await fs.symlink(path.join(workspaceRoot, 'proj', 'sub'), goodLink);

      await expect(resolveExisting(workspaceRoot, 'good-link/file.txt')).resolves.toBe(
        path.join(rootReal, 'proj', 'sub', 'file.txt'),
      );
    });

    it('throws not_found for missing paths inside root', async () => {
      await expect(resolveExisting(workspaceRoot, 'proj/missing.txt')).rejects.toMatchObject({
        code: 'not_found',
      });
    });
  });

  describe('resolveNew', () => {
    it('resolves a new path inside an existing directory', async () => {
      const rootReal = await fs.realpath(workspaceRoot);
      await expect(resolveNew(workspaceRoot, 'proj/new-dir', { mustNotExist: true })).resolves.toBe(
        path.join(rootReal, 'proj', 'new-dir'),
      );
    });

    it('rejects bad basenames and invalid paths', async () => {
      await expect(resolveNew(workspaceRoot, '')).rejects.toMatchObject({ code: 'invalid_path' });
      await expect(resolveNew(workspaceRoot, '.')).rejects.toMatchObject({ code: 'invalid_path' });
      await expect(resolveNew(workspaceRoot, '..')).rejects.toMatchObject({ code: 'invalid_path' });
      await expect(resolveNew(workspaceRoot, 'proj/..')).rejects.toMatchObject({
        code: 'invalid_path',
      });
      await expect(resolveNew(workspaceRoot, 'proj/.')).rejects.toMatchObject({
        code: 'invalid_path',
      });
      await expect(resolveNew(workspaceRoot, 'proj/')).rejects.toMatchObject({
        code: 'invalid_path',
      });
      await expect(resolveNew(workspaceRoot, 'proj/a\0b')).rejects.toMatchObject({
        code: 'invalid_path',
      });

      const tooLong = 'a'.repeat(256);
      await expect(resolveNew(workspaceRoot, `proj/${tooLong}`)).rejects.toMatchObject({
        code: 'invalid_path',
      });
    });

    it('rejects paths escaping workspace', async () => {
      await expect(resolveNew(workspaceRoot, '../escape')).rejects.toMatchObject({
        code: 'outside_workspace',
      });
      await expect(resolveNew(workspaceRoot, path.join(outsideDir, 'evil'))).rejects.toMatchObject({
        code: 'outside_workspace',
      });
    });

    it('rejects existing target when mustNotExist is true', async () => {
      await expect(
        resolveNew(workspaceRoot, 'proj/sub/file.txt', { mustNotExist: true }),
      ).rejects.toMatchObject({
        code: 'already_exists',
      });
    });

    it('allows existing target when mustNotExist is false, unless it is an escaping symlink', async () => {
      const rootReal = await fs.realpath(workspaceRoot);
      await expect(resolveNew(workspaceRoot, 'proj/sub/file.txt')).resolves.toBe(
        path.join(rootReal, 'proj', 'sub', 'file.txt'),
      );

      const escapingLink = path.join(workspaceRoot, 'escape-file');
      await fs.symlink(path.join(outsideDir, 'secret.txt'), escapingLink);
      await expect(resolveNew(workspaceRoot, 'escape-file')).rejects.toMatchObject({
        code: 'outside_workspace',
      });
    });
  });

  describe('toRelative', () => {
    it('returns workspace-relative paths', async () => {
      const rootReal = await fs.realpath(workspaceRoot);
      expect(toRelative(workspaceRoot, rootReal)).toBe('');
      expect(toRelative(workspaceRoot, path.join(rootReal, 'proj', 'sub'))).toBe(
        path.join('proj', 'sub'),
      );
      expect(() => toRelative(workspaceRoot, outsideDir)).toThrowError(PathError);
    });
  });
});
