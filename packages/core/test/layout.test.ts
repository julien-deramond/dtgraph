import { describe, expect, it } from 'vitest';

import { computeDependencyLevels, layeredColumns, tokenGroup } from '../src/layout.js';

function referencesFrom(map: Record<string, string[]>): (key: string) => string[] {
  return (key) => map[key] ?? [];
}

describe('computeDependencyLevels', () => {
  it('puts primitives at 0 and each consumer one past the deepest token it references', () => {
    const levels = computeDependencyLevels(
      ['color.blue', 'semantic.primary', 'button.bg', 'button.border', 'spacing.md'],
      referencesFrom({
        'semantic.primary': ['color.blue'],
        'button.bg': ['semantic.primary'],
        // References both a primitive and a level-1 token: the deeper one wins.
        'button.border': ['color.blue', 'semantic.primary'],
      }),
    );
    expect(Object.fromEntries(levels)).toEqual({
      'color.blue': 0,
      'semantic.primary': 1,
      'button.bg': 2,
      'button.border': 2,
      'spacing.md': 0,
    });
  });

  it('ignores self-references and references to unknown keys', () => {
    const levels = computeDependencyLevels(
      ['a', 'b'],
      referencesFrom({ a: ['a', 'missing'], b: ['a'] }),
    );
    expect(Object.fromEntries(levels)).toEqual({ a: 0, b: 1 });
  });

  it('terminates on a cycle instead of recursing forever', () => {
    const levels = computeDependencyLevels(['a', 'b'], referencesFrom({ a: ['b'], b: ['a'] }));
    expect(levels.size).toBe(2);
    for (const level of levels.values()) expect(Number.isFinite(level)).toBe(true);
  });
});

describe('layeredColumns', () => {
  it('groups keys by level, ordered by group then key', () => {
    const levels = new Map([
      ['size.sm', 0],
      ['color.red', 0],
      ['root', 0],
      ['color.blue', 0],
      ['button.bg', 1],
    ]);
    const columns = layeredColumns(levels, (key) => tokenGroup(key.split('.')));
    expect(columns).toEqual([['root', 'color.blue', 'color.red', 'size.sm'], ['button.bg']]);
  });

  it('turns a gap in the levels into an empty column', () => {
    const columns = layeredColumns(
      new Map([
        ['a', 0],
        ['b', 2],
      ]),
      () => '',
    );
    expect(columns).toEqual([['a'], [], ['b']]);
  });
});

describe('tokenGroup', () => {
  it('is the first path segment, or "" for a root-level token', () => {
    expect(tokenGroup(['color', 'blue'])).toBe('color');
    expect(tokenGroup(['root'])).toBe('');
  });
});
