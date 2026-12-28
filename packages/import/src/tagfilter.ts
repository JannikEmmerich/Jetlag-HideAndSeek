import { allowsMissing, type TagFilter, type TagRule } from '@app/spiel';

export type Tags = Record<string, string>;

type Test = (tags: Tags) => boolean;

function compileRule(rule: TagRule): Test {
  const tests = Object.entries(rule).map(([key, patterns]): Test => {
    const any = patterns.includes('*');
    const exact = new Set(patterns.filter((p) => !p.startsWith('~')));
    const regexes = patterns.filter((p) => p.startsWith('~')).map((p) => new RegExp(p.slice(1)));
    return (tags) => {
      const value = tags[key];
      if (value === undefined) return allowsMissing(patterns);
      return any || exact.has(value) || regexes.some((r) => r.test(value));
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
  const keyOf = (rule: TagRule) => Object.keys(rule).find((key) => !allowsMissing(rule[key]))!;
  return new Set(filters.flatMap((f) => f.any.map(keyOf)));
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
      if (allowsMissing(patterns)) {
        // „Fehlt oder ist x“ lässt sich nicht in einer Bedingung sagen. Dann kommt mehr zurück.
        return patterns.length === 1 ? `[!${quote(key)}]` : '';
      }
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
