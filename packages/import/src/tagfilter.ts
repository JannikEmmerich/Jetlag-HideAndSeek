import type { TagFilter, TagRule } from '@app/spiel';

export type Tags = Record<string, string>;

type Test = (tags: Tags) => boolean;

function compileRule(rule: TagRule): Test {
  const tests = Object.entries(rule).map(([key, patterns]): Test => {
    if (patterns.includes('*')) return (tags) => tags[key] !== undefined;
    const exact = new Set(patterns.filter((p) => !p.startsWith('~')));
    const regexes = patterns.filter((p) => p.startsWith('~')).map((p) => new RegExp(p.slice(1)));
    return (tags) => {
      const value = tags[key];
      return value !== undefined && (exact.has(value) || regexes.some((r) => r.test(value)));
    };
  });
  return (tags) => tests.every((test) => test(tags));
}

const compiled = new WeakMap<TagFilter, Test>();

/** Trifft eine Regel aus `any` ganz zu und keine aus `none`? */
export function matchesFilter(filter: TagFilter, tags: Tags): boolean {
  let test = compiled.get(filter);
  if (!test) {
    const any = filter.any.map(compileRule);
    const none = filter.none.map(compileRule);
    test = (t) => any.some((rule) => rule(t)) && !none.some((rule) => rule(t));
    compiled.set(filter, test);
  }
  return test(tags);
}

/** Je Regel ein Schlüssel, den ein passendes Objekt haben muss. Zum Vorsortieren. */
export function requiredKeys(filters: TagFilter[]): Set<string> {
  return new Set(filters.flatMap((f) => f.any.map((rule) => Object.keys(rule)[0])));
}

function quote(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
}

function escapeRegex(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}

/**
 * Übersetzt eine Regel in Overpass QL, zum Beispiel `["leisure"="park"]["name"]`.
 * Ausschlüsse fehlen hier absichtlich, die prüft matchesFilter() für beide Quellen gleich.
 */
export function ruleToOverpass(rule: TagRule): string {
  return Object.entries(rule)
    .map(([key, patterns]) => {
      if (patterns.includes('*')) return `[${quote(key)}]`;
      if (patterns.length === 1 && !patterns[0].startsWith('~')) {
        return `[${quote(key)}=${quote(patterns[0])}]`;
      }
      const alternatives = patterns.map((p) =>
        p.startsWith('~') ? `(${p.slice(1)})` : `^${escapeRegex(p)}$`,
      );
      return `[${quote(key)}~${quote(alternatives.join('|'))}]`;
    })
    .join('');
}
