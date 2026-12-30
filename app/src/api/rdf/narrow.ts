import type { OntologyModel } from '../types';
import { DEFAULT_MAP, drawnBy, graphFromRows, withoutItems } from './graph';
import type { GraphPreset } from './presets';
import { technicalRows, type Compact } from './names';
import type { SelectRow } from './sparqlResult';

/**
 * How the UI narrows what a view's queries gave, without asking SPARQL again (data flows one way):
 *  - hides filters: each filter with a `hides` query (SELECT ?item, and ?group ?label to mark them) runs once with
 *    the view; a filter switched on drops its items from every widget. The core knows no filter by name.
 *  - the language: a query that names things in several languages gives one row per language with a ?lang column;
 *    one language is picked per thing (rows with the same item, parent, group, h, r and t);
 *  - the names: annotated (the queries' labels) or technical (each name as its IRI with the file's prefixes, names.ts).
 */
export interface NarrowChoice {
  /** The ids of the hides filters switched on. */
  hiding: readonly string[];
  /** The language picked in the Filters dialog; null = the most common one in the data. */
  lang: string | null;
  /** Technical names (Filters dialog): IRIs with the file's prefixes instead of labels. */
  technical: boolean;
}

/** The columns that say which thing a row is about: rows alike in these are one thing, named in one language. */
const SAME_THING = ['item', 'parent', 'group', 'h', 'r', 't'] as const;
const LANG = 'lang';

/** The languages the rows name things in (sorted). */
export function languagesOf(lists: ReadonlyArray<readonly SelectRow[]>): string[] {
  return [...new Set(lists.flatMap((rows) => rows.map((r) => r[LANG]).filter((v): v is string => !!v)))].sort();
}

/** The language most of the rows use ('' = none). */
export function commonLanguage(rows: readonly SelectRow[]): string {
  const count = new Map<string, number>();
  for (const r of rows) if (r[LANG]) count.set(r[LANG], (count.get(r[LANG]) ?? 0) + 1);
  return [...count].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))[0]?.[0] ?? '';
}

/** Each item's marks from the hides queries' ?group ?label (style flags, a node page row: "Status: Deprecated"). */
export function marksOf(rows: readonly SelectRow[]): Map<string, Array<{ group: string; label: string }>> {
  const out = new Map<string, Array<{ group: string; label: string }>>();
  for (const { item, group = '', label } of rows) if (item && label) out.set(item, [...(out.get(item) ?? []), { group, label }]);
  return out;
}

/** The items of some rows (a hides query's). */
export const itemsOf = (rows: readonly SelectRow[]) => new Set(rows.map((r) => r.item).filter((v): v is string => !!v));

/**
 * The rows kept: none with a hidden item in `itemColumns` (none given = any column), and, where rows have a ?lang,
 * one language per thing: `lang`, else the rows without one, else the first row's. With `compact`: technical names.
 */
export function narrowRows(rows: readonly SelectRow[], hidden: ReadonlySet<string>, lang: string, itemColumns?: readonly string[], compact?: Compact): SelectRow[] {
  const kept = pickLanguage(hidden.size ? rows.filter((r) => !(itemColumns ?? Object.keys(r)).some((c) => r[c] !== undefined && hidden.has(r[c]!))) : [...rows], lang);
  return compact ? technicalRows(kept, compact) : kept;
}

/** One language per thing (see narrowRows). */
function pickLanguage(out: SelectRow[], lang: string): SelectRow[] {
  if (!out.some((r) => r[LANG])) return out;
  const things = new Map<string, SelectRow[]>();
  for (const r of out) {
    const key = JSON.stringify(SAME_THING.map((c) => r[c] ?? null));
    things.set(key, [...(things.get(key) ?? []), r]);
  }
  const keep = new Set<SelectRow>();
  for (const group of things.values()) {
    const values = group.map((r) => r[LANG] ?? '');
    const value = values.includes(lang) ? lang : values.includes('') ? '' : values[0];
    for (const r of group) if ((r[LANG] ?? '') === value) keep.add(r);
  }
  return out.filter((r) => keep.has(r));
}

/** What one run of a view's chain gave (usePresetGraph): its widget queries' rows, each hides query's rows, and the triples its own queries made. */
export interface ViewRun {
  draw: SelectRow[];
  names: SelectRow[];
  tree: SelectRow[] | null;
  chips: SelectRow[] | null;
  /** By filter id. */
  hides: Record<string, SelectRow[]>;
  /** The graph panels' own draw queries' rows, by query. */
  drawn: Record<string, SelectRow[]>;
  own: Array<{ subject: string; object: string }>;
}

/**
 * A view's run narrowed for every widget: `graph` without the hidden things, `full` with them (marks as node
 * flags); names and kinds of things; the tree rows (a hidden thing's children take its place: `hidden`, `struck`
 * for buildOverview) and the chips rows; the languages found and the one in effect; each graph panel's own graph
 * (`panels`, by its draw query). `ownKinds`: node kinds of what the view's own queries made.
 */
export function narrowedView(model: OntologyModel, preset: GraphPreset, raw: ViewRun, choice: NarrowChoice, compact?: Compact) {
  const marks = marksOf(Object.values(raw.hides).flat());
  const hidden = new Set(choice.hiding.flatMap((id) => [...itemsOf(raw.hides[id] ?? [])]));
  const languages = languagesOf([raw.draw, raw.names]);
  const lang = choice.lang && languages.includes(choice.lang) ? choice.lang : commonLanguage(raw.names);
  const none = new Set<string>();
  const full = graphFromRows(model, narrowRows(raw.draw, none, lang, undefined, compact), preset.map ?? DEFAULT_MAP, marks);
  // Kinds of what its own queries made (they may only add links between things the base typed).
  const own = drawnBy(full, raw.own);
  const ownKinds = [...new Set(full.nodes.filter((n) => own.has(n.id)).map((n) => n.kind))];
  // What the labels query calls things (also those the graph does not draw), for node pages and links.
  const labels: Record<string, string> = {};
  const kinds: Record<string, string> = {};
  for (const row of narrowRows(raw.names, none, lang, undefined, compact)) {
    if (!row.item) continue;
    if (row.label) labels[row.item] ??= row.label;
    if (row.kind) kinds[row.item] ??= row.kind;
  }
  // Things a filter hides at first (e.g. deprecated) are struck through when it is switched off.
  const struck = new Set(preset.hides.filter((h) => h.default).flatMap((h) => [...itemsOf(raw.hides[h.id] ?? [])]));
  return {
    graph: withoutItems(full, hidden),
    full,
    hidden,
    marks,
    struck,
    languages,
    lang,
    compact,
    labels,
    kinds,
    ownKinds,
    panels: Object.fromEntries(
      Object.entries(raw.drawn).map(([query, rows]) => {
        const own = graphFromRows(model, narrowRows(rows, none, lang, undefined, compact), DEFAULT_MAP, marks);
        return [query, { full: own, graph: withoutItems(own, hidden), hidden }];
      }),
    ),
    tree: raw.tree && narrowRows(raw.tree, none, lang, undefined, compact),
    chips: raw.chips && narrowRows(raw.chips, hidden, lang, ['item'], compact),
  };
}
