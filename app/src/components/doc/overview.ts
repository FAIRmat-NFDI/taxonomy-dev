import { compactIri, type AxiomKind, type ExpressionKind, type OntologyGraph, type OntologyModel, type SelectRow } from '@/api';

/**
 * View model of the Overview tree (pure).
 *
 *  Metadata             ontology header, namespaces, imports
 *  <the tree query>     the view's tree query rows (SELECT ?item ?parent ?group ?label): items without a ?group at
 *                       the top level, then one group per ?group (row order); each a tree along ?parent
 *  Axioms               by kind (disjointness, GCIs, negative assertions, …)  ┐ the OWL axiom widget
 *  Expressions          anonymous class expressions, by kind                  ┘ (from the model)
 *
 * A thing with several parents appears under each of them (WebProtégé style), so item
 * ids are paths; `target` is the node id that goes into the URL (`?node=`).
 */
export type OverviewKind = 'group' | 'ontology' | 'namespace' | 'import' | 'thing' | 'expression' | 'axiom' | 'more';

export interface OverviewItem {
  id: string;
  label: string;
  kind: OverviewKind;
  /** Selectable node: entity IRI, expression id, or axiom id. */
  target?: string;
  /** Icon colour: the look of the thing's kind in the view's graph. */
  color?: string;
  /** Number of leaves below a group. */
  count?: number;
  /** cycle: this class is its own ancestor here (children not repeated). */
  flags?: Array<'cycle' | 'external' | 'deprecated'>;
  children?: OverviewItem[];
}

export interface Overview {
  items: OverviewItem[];
  /** First tree item showing each target, with its ancestors (for reveal + selection). */
  locate: Map<string, { itemId: string; ancestors: string[] }>;
  /** Tree item id → selectable target. */
  targetOf: Map<string, string>;
  defaultExpanded: string[];
}

/** Upper bound on tree items (multiple inheritance can multiply paths). */
const MAX_ITEMS = 20_000;

const AXIOM_GROUPS: Array<[AxiomKind, string]> = [
  ['AllDisjointClasses', 'Disjoint classes'],
  ['GeneralClassInclusion', 'General class axioms'],
  ['AllDisjointProperties', 'Disjoint properties'],
  ['AllDifferent', 'Different individuals'],
  ['NegativePropertyAssertion', 'Negative assertions'],
  ['AnnotatedAxiom', 'Annotated axioms'],
];

const EXPRESSION_GROUPS: Array<[ExpressionKind, string]> = [
  ['restriction', 'Restrictions'],
  ['intersection', 'Intersections'],
  ['union', 'Unions'],
  ['complement', 'Complements'],
  ['oneOf', 'Enumerations'],
  ['dataRange', 'Data ranges'],
  ['inverse', 'Inverse properties'],
  ['anonymousIndividual', 'Anonymous individuals'],
  ['other', 'Other'],
];

/** What the tree query lists, and the view's graph for names, kinds and looks. */
export interface OverviewRows {
  rows: SelectRow[];
  graph: OntologyGraph;
  /** Icon colour of a node kind (its look in the graph). */
  colorOf: (kind: string, order?: number) => string;
}

const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });

interface TreeNode {
  label: string;
  flags?: OverviewItem['flags'];
  color?: string;
  hidden?: boolean;
}

/** Tree items below `iris`: cycles marked (not repeated), hidden things leave their children in their place, a budget on items. */
function treeBuilder(childrenOf: (iri: string) => string[], node: (iri: string) => TreeNode, budget: { left: number }) {
  const tree = (iris: string[], parentId: string, path: Set<string>): OverviewItem[] => {
    const items: OverviewItem[] = [];
    for (const iri of iris) {
      if (budget.left-- <= 0) {
        items.push({ id: `${parentId}>…`, label: 'Too many items to show', kind: 'more' });
        break;
      }
      const n = node(iri);
      const id = `${parentId}>${iri}`;
      const look = n.color ? { color: n.color } : {};
      if (path.has(iri)) {
        items.push({ id, label: n.label, kind: 'thing', target: iri, flags: ['cycle'], ...look });
        continue;
      }
      path.add(iri);
      const children = tree(childrenOf(iri), id, path);
      path.delete(iri);
      if (n.hidden) {
        items.push(...children);
        continue;
      }
      items.push({ id, label: n.label, kind: 'thing', target: iri, flags: n.flags, ...look, children: children.length ? children : undefined });
    }
    return items;
  };
  return tree;
}

const group = (id: string, label: string, children: OverviewItem[]): OverviewItem => ({
  id,
  label,
  kind: 'group',
  count: countLeaves(children),
  children,
});

/** The tree query's rows as tree items: the top level (no ?group), then one group per ?group in row order. */
function rowItems(model: OntologyModel, { rows, graph, colorOf }: OverviewRows, hideDeprecated: boolean, budget: { left: number }): { top: OverviewItem[]; groups: OverviewItem[] } {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const names = new Map<string, string>();
  const groups = new Map<string, { members: Set<string>; parents: Map<string, Set<string>> }>();
  for (const row of rows) {
    if (!row.item) continue;
    if (row.label && !names.has(row.item)) names.set(row.item, row.label);
    const key = row.group ?? '';
    const g = groups.get(key) ?? { members: new Set(), parents: new Map() };
    groups.set(key, g);
    g.members.add(row.item);
    if (row.parent && row.parent !== row.item) g.parents.set(row.item, (g.parents.get(row.item) ?? new Set()).add(row.parent));
  }
  const label = (id: string) => names.get(id) ?? nodes.get(id)?.label ?? compactIri(id, model.prefixes);
  const sorted = (ids: Iterable<string>) => [...ids].sort((a, b) => label(a).localeCompare(label(b), undefined, { sensitivity: 'base' }) || a.localeCompare(b));
  const deprecated = (id: string) => !!model.entities[id]?.deprecated;
  const node = (id: string): TreeNode => {
    const n = nodes.get(id);
    const flags: NonNullable<OverviewItem['flags']> = [];
    if (n ? n.external : model.entities[id] && !model.entities[id].declared) flags.push('external');
    if (deprecated(id)) flags.push('deprecated');
    return { label: label(id), flags: flags.length ? flags : undefined, color: n ? colorOf(n.kind, n.kindOrder) : undefined, hidden: hideDeprecated && deprecated(id) };
  };

  const top: OverviewItem[] = [];
  const grouped: OverviewItem[] = [];
  for (const [key, { members, parents }] of groups) {
    // Parents within the same group only.
    const parentsOf = (id: string) => [...(parents.get(id) ?? [])].filter((p) => members.has(p));
    const children = new Map<string, string[]>();
    for (const id of members) for (const p of parentsOf(id)) children.set(p, [...(children.get(p) ?? []), id]);
    const tree = treeBuilder((id) => sorted(children.get(id) ?? []), node, budget);
    const groupId = key ? `group>${key}` : 'top';
    const items = tree(sorted([...members].filter((id) => !parentsOf(id).length)), groupId, new Set());
    // Things only reachable through a cycle (A under B, B under A) have no root: enter each such cycle once.
    const reached = new Set<string>();
    const mark = (list: OverviewItem[]) => list.forEach((i) => (i.target && reached.add(i.target), mark(i.children ?? [])));
    mark(items);
    for (const id of sorted(members)) {
      if (reached.has(id) || (hideDeprecated && deprecated(id))) continue;
      const more = tree([id], groupId, new Set());
      mark(more);
      items.push(...more);
    }
    if (!key) top.push(...items);
    else if (items.length) grouped.push(group(groupId, key, items));
  }
  return { top, groups: grouped };
}

/**
 * The Overview: Metadata, the view's tree query rows (null = still running or none), then the axiom widget's groups.
 * `hideDeprecated`: leave deprecated things out; the children of a hidden thing take its place.
 */
export function buildOverview(model: OntologyModel, view: OverviewRows | null, { hideDeprecated = false } = {}): Overview {
  const budget = { left: MAX_ITEMS };

  // Metadata
  const metadata: OverviewItem[] = [];
  if (model.header) metadata.push({ id: 'meta>ontology', label: model.header.label, kind: 'ontology', target: model.header.iri });
  const prefixes = Object.entries(model.prefixes).sort(([a], [b]) => a.localeCompare(b));
  if (prefixes.length) {
    metadata.push(
      group(
        'meta>namespaces',
        'Namespaces',
        prefixes.map(([prefix, iri]) => ({ id: `meta>ns>${prefix}`, label: `${prefix || '(default)'}: ${iri}`, kind: 'namespace' })),
      ),
    );
  }
  if (model.header?.imports.length) {
    metadata.push(
      group(
        'meta>imports',
        'Imports',
        model.header.imports.map((iri) => ({ id: `meta>import>${iri}`, label: compactIri(iri, model.prefixes), kind: 'import' })),
      ),
    );
  }

  const top: OverviewItem[] = [];
  if (metadata.length) top.push(group('metadata', 'Metadata', metadata));

  const listed = view ? rowItems(model, view, hideDeprecated, budget) : { top: [], groups: [] };
  top.push(...listed.top, ...listed.groups);

  // Axioms
  const axiomGroups = AXIOM_GROUPS.map(([kind, label]) => {
    const items = Object.values(model.axioms)
      .filter((a) => a.kind === kind)
      .map((a) => ({ id: `axioms>${a.id}`, label: a.text, kind: 'axiom' as const, target: a.id }));
    return items.length ? group(`axioms>${kind}`, label, items) : null;
  }).filter((g): g is OverviewItem => !!g);
  if (axiomGroups.length) top.push(group('axioms', 'Axioms', axiomGroups));

  // Expressions (top-level only; nested ones are part of their parent's text)
  const expressionGroups = EXPRESSION_GROUPS.map(([kind, label]) => {
    const items = Object.values(model.expressions)
      .filter((x) => x.kind === kind && !x.nested)
      .map((x) => ({ id: `expressions>${x.id}`, label: x.text, kind: 'expression' as const, target: x.id }))
      .sort(byLabel);
    return items.length ? group(`expressions>${kind}`, label, items) : null;
  }).filter((g): g is OverviewItem => !!g);
  if (expressionGroups.length) top.push(group('expressions', 'Expressions', expressionGroups));

  // Index: first occurrence of every target (depth-first, top to bottom)
  const locate: Overview['locate'] = new Map();
  const targetOf: Overview['targetOf'] = new Map();
  const walk = (items: OverviewItem[], ancestors: string[]) => {
    for (const item of items) {
      if (item.target) targetOf.set(item.id, item.target);
      if (item.target && !locate.has(item.target)) locate.set(item.target, { itemId: item.id, ancestors });
      if (item.children) walk(item.children, [...ancestors, item.id]);
    }
  };
  walk(top, []);

  return { items: top, locate, targetOf, defaultExpanded: ['metadata', ...listed.top.map((i) => i.id)] };
}

function countLeaves(items: OverviewItem[]): number {
  return items.reduce((n, item) => n + (item.kind === 'group' ? (item.count ?? 0) : 1), 0);
}

/**
 * Overview filtered by a search text (label, CURIE-ish IRI tail or full IRI; case-insensitive).
 * Keeps every match (with its own subtree, collapsed) and the path to it; `expanded` opens
 * those paths. Returns null for an empty query.
 */
export interface OverviewFilter {
  items: OverviewItem[];
  expanded: string[];
  matches: number;
}

export function filterOverview(items: OverviewItem[], query: string): OverviewFilter | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const expanded: string[] = [];
  let matches = 0;
  const hit = (item: OverviewItem) => item.label.toLowerCase().includes(q) || (item.target?.toLowerCase().includes(q) ?? false);

  const visit = (list: OverviewItem[]): OverviewItem[] =>
    list.flatMap((item) => {
      const children = item.children ? visit(item.children) : [];
      if (item.kind !== 'group' && hit(item)) {
        matches++;
        // A match keeps its whole subtree (collapsed) — unless more matches are inside it: then it
        // opens and shows just the branches leading to those.
        if (!children.length) return [item];
        expanded.push(item.id);
        return [{ ...item, children }];
      }
      if (!children.length) return item.kind === 'group' && hit(item) ? [item] : [];
      expanded.push(item.id);
      return [{ ...item, children, count: item.kind === 'group' ? countLeaves(children) : item.count }];
    });

  return { items: visit(items), expanded, matches };
}
