/**
 * The layered, left-to-right layout shared by the static SVG renderer and `@dtgraph/viewer`'s
 * small-graph layout: primitives in the left column, each consumer one column right of the
 * deepest token it references, rows grouped. Both work on plain string keys (dotted token paths)
 * and a callback for what each key references, so neither renderer has to adopt the other's
 * graph structure.
 */

/** The top-level group a token belongs to: its first path segment, `""` for a root-level token. */
export function tokenGroup(path: readonly string[]): string {
  return path.length > 1 ? path[0] : '';
}

/**
 * Dependency level of every key: 0 for keys that reference nothing (primitives and isolates),
 * else one more than the deepest key they reference. A token graph is acyclic by construction;
 * a visited set still guards the walk, so a malformed graph cannot recurse forever. A reference
 * to a key that is not in `keys` is ignored.
 */
export function computeDependencyLevels(
  keys: Iterable<string>,
  referencesOf: (key: string) => Iterable<string>,
): Map<string, number> {
  const known = new Set(keys);
  const levels = new Map<string, number>();
  const visiting = new Set<string>();
  const level = (key: string): number => {
    const cached = levels.get(key);
    if (cached !== undefined) return cached;
    if (visiting.has(key)) return 0;
    visiting.add(key);
    let result = 0;
    for (const target of referencesOf(key)) {
      if (target !== key && known.has(target)) result = Math.max(result, level(target) + 1);
    }
    visiting.delete(key);
    levels.set(key, result);
    return result;
  };
  for (const key of known) level(key);
  return levels;
}

/**
 * Group keys into columns by level (index = level), each column ordered by group then key so
 * related tokens sit together. Levels from {@link computeDependencyLevels} are contiguous (a key
 * at level `n` references one at level `n - 1`); a gap in levels from elsewhere comes back as an
 * empty column rather than a hole in the array.
 */
export function layeredColumns(
  levels: ReadonlyMap<string, number>,
  groupOf: (key: string) => string,
): string[][] {
  const columns: string[][] = [];
  for (const [key, level] of levels) {
    const column = columns[level];
    if (column === undefined) columns[level] = [key];
    else column.push(key);
  }
  for (let index = 0; index < columns.length; index++) {
    if (columns[index] === undefined) columns[index] = [];
  }
  for (const column of columns) {
    column.sort((a, b) => {
      const ga = groupOf(a);
      const gb = groupOf(b);
      return ga === gb ? a.localeCompare(b) : ga.localeCompare(gb);
    });
  }
  return columns;
}
