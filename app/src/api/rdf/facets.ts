import type { OntologyModel } from '../types';
import { DEFAULT_MAP, drawnBy, graphFromRows, withoutItems } from './graph';
import type { GraphPreset } from './presets';
import type { SelectRow } from './sparqlResult';

/**
 * Facets: how the UI narrows what a view's queries gave, without asking SPARQL again (data flows one way). The core
 * knows no facet by name: chip groups and chips come from the data, and from config only which are off at first.
 *  - item facets: the view's facets query, SELECT ?item ?group ?label. A chip off drops its items from every widget.
 *  - column facets: a row column whose value varies per row (e.g. ?lang) with some others (`varies`, e.g. ?label):
 *    the rows alike in every other column are one thing, and one value is picked per thing.
 */
export interface FacetChoice {
  /** Chip labels switched off (item facets). */
  off: readonly string[];
  /** The picked value per facet column (e.g. { lang: 'de' }). */
  columns: Readonly<Record<string, string>>;
}

/** A view's facet config ("facetsOff", "facetColumns"). */
export interface FacetConfig {
  off: readonly string[];
  columns: Readonly<Record<string, FacetColumn>>;
}

export interface FacetColumn {
  title: string;
  /** The columns whose values change with this one (e.g. a name per language). */
  varies: readonly string[];
  default?: string;
}

export interface FacetGroup {
  title: string;
  /** Set for a column facet (one value picked); unset for item facets (each chip on or off). */
  column?: string;
  chips: string[];
}

/** The facet chips, (title – chips) × n: the facets query's groups in row order, then one group per column with ≥ 2 values. */
export function facetGroups(facetRows: readonly SelectRow[], valueRows: ReadonlyArray<readonly SelectRow[]>, config: FacetConfig): FacetGroup[] {
  const groups = new Map<string, Set<string>>();
  for (const { group, label } of facetRows) if (group && label) groups.set(group, (groups.get(group) ?? new Set()).add(label));
  const out: FacetGroup[] = [...groups].map(([title, chips]) => ({ title, chips: [...chips] }));
  for (const [column, { title }] of Object.entries(config.columns)) {
    const values = [...new Set(valueRows.flatMap((rows) => rows.map((r) => r[column]).filter((v): v is string => !!v)))].sort();
    if (values.length > 1) out.push({ title, column, chips: values });
  }
  return out;
}

/** The choice in effect: the user's, else the view's config. */
export function effectiveChoice(choice: { off: readonly string[] | null; columns: Readonly<Record<string, string>> }, config: FacetConfig): FacetChoice {
  const columns: Record<string, string> = {};
  for (const [column, { default: value }] of Object.entries(config.columns)) if (value) columns[column] = value;
  return { off: choice.off ?? config.off, columns: { ...columns, ...choice.columns } };
}

/** Each item's chip labels (for style flags and node pages: "Status: Deprecated"). */
export function facetsOf(facetRows: readonly SelectRow[]): Map<string, Array<{ group: string; label: string }>> {
  const out = new Map<string, Array<{ group: string; label: string }>>();
  for (const { item, group = '', label } of facetRows) if (item && label) out.set(item, [...(out.get(item) ?? []), { group, label }]);
  return out;
}

/** The items a chip that is off hides (except `keep`, e.g. the node being viewed). */
export function hiddenItems(facetRows: readonly SelectRow[], off: readonly string[], keep: string | null = null): Set<string> {
  const no = new Set(off);
  return new Set(facetRows.filter((r) => r.item && r.item !== keep && r.label && no.has(r.label)).map((r) => r.item!));
}

/** A row's thing: its values but those that change with the facet column. */
const keyOf = (row: SelectRow, skip: ReadonlySet<string>) =>
  JSON.stringify(
    Object.entries(row)
      .filter(([k]) => !skip.has(k))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

/**
 * The rows the facets keep: no row with a hidden item in `itemColumns` (none given = any column), and per facet
 * column one value per thing (rows alike but in the column and those that vary with it): the picked value, else
 * the rows without one, else the first row's.
 */
export function applyFacets(
  rows: readonly SelectRow[],
  hidden: ReadonlySet<string>,
  picked: Readonly<Record<string, string>> = {},
  columns: FacetConfig['columns'] = {},
  itemColumns?: readonly string[],
): SelectRow[] {
  let out = hidden.size ? rows.filter((r) => !(itemColumns ?? Object.keys(r)).some((c) => r[c] !== undefined && hidden.has(r[c]!))) : [...rows];
  for (const [column, { varies }] of Object.entries(columns)) {
    if (!out.some((r) => r[column])) continue;
    const pick = picked[column] ?? '';
    const skip = new Set([column, ...varies]);
    const groups = new Map<string, SelectRow[]>();
    for (const r of out) {
      const key = keyOf(r, skip);
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const keep = new Set<SelectRow>();
    for (const group of groups.values()) {
      const values = group.map((r) => r[column] ?? '');
      const value = values.includes(pick) ? pick : values.includes('') ? '' : values[0];
      for (const r of group) if ((r[column] ?? '') === value) keep.add(r);
    }
    out = out.filter((r) => keep.has(r));
  }
  return out;
}

/** What one run of a view's chain gave (usePresetGraph): its widget queries' rows, and the triples its own queries made. */
export interface ViewRun {
  draw: SelectRow[];
  names: SelectRow[];
  tree: SelectRow[] | null;
  chips: SelectRow[] | null;
  facets: SelectRow[];
  own: Array<{ subject: string; object: string }>;
}

/**
 * A view's run with the facets applied, for every widget: `graph` without the hidden things, `full` with them (facet
 * chips as node flags); names and kinds of things; the tree rows (a hidden thing's children take its place:
 * `hidden`, `struck` for buildOverview) and the chips rows; the Filters dialog's `groups`. `ownKinds`: node kinds
 * of what the view's own queries made.
 */
export function facetedView(model: OntologyModel, preset: GraphPreset, raw: ViewRun, choice: FacetChoice) {
  const marks = facetsOf(raw.facets);
  const hidden = hiddenItems(raw.facets, choice.off);
  const full = graphFromRows(model, applyFacets(raw.draw, new Set(), choice.columns, preset.facetConfig.columns), preset.map ?? DEFAULT_MAP, marks);
  // Kinds of what its own queries made (they may only add links between things the base typed).
  const own = drawnBy(full, raw.own);
  const ownKinds = [...new Set(full.nodes.filter((n) => own.has(n.id)).map((n) => n.kind))];
  // What the labels query calls things (also those the graph does not draw), for node pages and links.
  const labels: Record<string, string> = {};
  const kinds: Record<string, string> = {};
  for (const row of applyFacets(raw.names, new Set(), choice.columns, preset.facetConfig.columns)) {
    if (!row.item) continue;
    if (row.label) labels[row.item] ??= row.label;
    if (row.kind) kinds[row.item] ??= row.kind;
  }
  // Things hidden at first (e.g. deprecated) are struck through when a chip shows them.
  const offAtFirst = new Set(preset.facetConfig.off);
  const struck = new Set(raw.facets.filter((r) => r.item && r.label && offAtFirst.has(r.label)).map((r) => r.item!));
  return {
    graph: withoutItems(full, hidden),
    full,
    hidden,
    marks,
    struck,
    groups: facetGroups(raw.facets, [raw.draw, raw.names], preset.facetConfig),
    labels,
    kinds,
    ownKinds,
    tree: raw.tree && applyFacets(raw.tree, new Set(), choice.columns, preset.facetConfig.columns),
    chips: raw.chips && applyFacets(raw.chips, hidden, choice.columns, preset.facetConfig.columns, ['item']),
  };
}
