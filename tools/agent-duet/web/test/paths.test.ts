import { describe, expect, it } from 'vitest';
import {
  basenameRelPath,
  joinRelPath,
  joinSessionPath,
  normalizeRelPath,
} from '../src/paths';

describe('paths helpers', () => {
  it('normalizeRelPath trims slashes, whitespace, and root dot', () => {
    expect(normalizeRelPath('')).toBe('');
    expect(normalizeRelPath(' . ')).toBe('');
    expect(normalizeRelPath('///foo/bar///')).toBe('foo/bar');
  });

  it('joinRelPath joins, normalizes, and resolves .. segments', () => {
    expect(joinRelPath('', 'src')).toBe('src');
    expect(joinRelPath('.', 'src')).toBe('src');
    expect(joinRelPath('parent', ' repo ')).toBe('parent/repo');
    expect(joinRelPath('a/b', '..')).toBe('a');
    expect(joinRelPath('a', '..')).toBe('');
    expect(joinRelPath('', '..')).toBe('..');
    expect(joinRelPath('..', '..')).toBe('../..');
    expect(joinRelPath('a/b', '.')).toBe('a/b');
  });

  it('joinSessionPath returns "." for root', () => {
    expect(joinSessionPath('.', '.')).toBe('.');
    expect(joinSessionPath('src', '..')).toBe('.');
    expect(joinSessionPath('.', 'src')).toBe('src');
    expect(joinSessionPath('.', '..')).toBe('..');
  });

  it('basenameRelPath returns trailing segment or fallback', () => {
    expect(basenameRelPath('')).toBe('workspace');
    expect(basenameRelPath('.')).toBe('workspace');
    expect(basenameRelPath('/a/b/project/')).toBe('project');
    expect(basenameRelPath('', 'root')).toBe('root');
  });
});
