import type { ColumnMap, OntologyGraph } from './graph';
import type { SelectRow } from './sparqlResult';

/**
 * A base's one output (its draw rows, presets/README.md) is every global widget: the graph, the /doc tree, the /graph
 * chips and the names. So they never disagree, and what a filter adds or hides reaches all of them.
 */

const isNodeRow = (r: SelectRow) => !!r.h && (!r.r || !r.t);

/** The rows that draw (links, node rows of drawn things) and those that only list a thing (?drawn false, nothing draws it). */
export function splitOutput(rows: readonly SelectRow[], map: ColumnMap): { drawn: SelectRow[]; listed: SelectRow[] } {
  const shown = new Set<string>();
  for (const r of rows) {
    if (!r.h) continue;
    if (!isNodeRow(r)) {
      if (r.h !== r.t) shown.add(r.h).add(r.t!);
    } else if (r[map.drawn] !== 'false') shown.add(r.h);
  }
  return { drawn: rows.filter((r) => !r.h || shown.has(r.h)), listed: rows.filter((r) => isNodeRow(r) && !shown.has(r.h!)) };
}

/**
 * The tree rows (SELECT ?item ?parent ?group ?label, as buildOverview reads them): every thing with a node row, once
 * per ?group (none = the top level), under the things its `up` links point at (the tree keeps those in the same
 * folder). A thing's listing rows (?drawn false) say where it goes, else its other node rows do. Folders come in the
 * order of their first row.
 */
export function treeRows(rows: readonly SelectRow[], map: ColumnMap, drawn: OntologyGraph, listed: OntologyGraph): SelectRow[] {
  const nodes = new Map([...listed.nodes, ...drawn.nodes].map((n) => [n.id, n]));
  const listing = (r: SelectRow) => r[map.drawn] === 'false';
  const placed = new Set(rows.filter((r) => isNodeRow(r) && listing(r)).map((r) => r.h!));
  const parents = new Map<string, string[]>();
  for (const e of drawn.edges) if (e.up) parents.set(e.source, [...(parents.get(e.source) ?? []), e.target]);
  const out: SelectRow[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!isNodeRow(r) || !nodes.has(r.h!)) continue;
    const item = r.h!;
    if (placed.has(item) && !listing(r)) continue;
    const group = r[map.group] ?? '';
    if (seen.has(`${item}|${group}`)) continue;
    seen.add(`${item}|${group}`);
    const label = nodes.get(item)!.label;
    for (const parent of parents.get(item) ?? [undefined]) out.push({ item, label, ...(group ? { group } : {}), ...(parent ? { parent } : {}) });
  }
  return out;
}

/** The chip rows (SELECT ?item ?group): the named things drawn, in tree order, by their first folder, else their kind's name. */
export function chipRows(tree: readonly SelectRow[], graph: OntologyGraph): SelectRow[] {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const out = new Map<string, SelectRow>();
  for (const { item, group } of tree) {
    const n = nodes.get(item!);
    if (!n || n.blank || n.external || out.has(n.id)) continue;
    out.set(n.id, { item: n.id, group: group ?? n.kindName ?? n.kind });
  }
  return [...out.values()];
}

/** What things are called, and their kind's name: for node pages and links (also of things listed, not drawn). */
export function namesOf(graphs: readonly OntologyGraph[]): { labels: Record<string, string>; kinds: Record<string, string> } {
  const labels: Record<string, string> = {};
  const kinds: Record<string, string> = {};
  for (const n of graphs.flatMap((g) => g.nodes)) {
    labels[n.id] ??= n.label;
    if (n.kindName) kinds[n.id] ??= n.kindName;
  }
  return { labels, kinds };
}
