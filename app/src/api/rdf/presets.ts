import type { ColumnMap } from './graph';
import type { GraphStyle } from './presetStyle';
import { isGraphQuery } from './sparqlResult';

/**
 * A base (or a base with filters on: see selectView): SPARQL 1.1 only. Its CONSTRUCT queries build what it shows (one chain), and its draw query
 * (SELECT) turns that into h r t rows: the nodes and links to draw. Declared in `presets/views/*.json`, with its
 * queries as plain `.rq` files in `presets/queries/` (see presets/README.md).
 */
export interface GraphPreset {
  id: string;
  title: string;
  description: string;
  /** Listed first in the Filters dialog; "hidden": true lists it after the others. */
  shown: boolean;
  /** Node kinds (the draw query's ?kind) the legend starts with ("show"); empty = every kind it draws. */
  show: string[];
  /** Its own CONSTRUCT queries, in order (after the base's, if it adds to one). */
  rules: string[];
  /** Set when filters are on: the base whose queries run first; `rules` are the filters' queries. */
  base?: GraphPreset;
  /** Its look: the style files no entry names, then its own (else the default base's), then the filters'. */
  style: GraphStyle;
  /** The draw query (SELECT ?h ?r ?t …, run at the end of the chain): its rows are the graph. */
  draw?: string;
  /** Which of the draw query's other columns gives which part of the picture ("map"; inherited like a widget). */
  map?: ColumnMap;
  /** Names (SELECT ?item ?label ?kind, at the end of the chain): what node pages and links call things the graph does not draw. */
  labels?: string;
  /** Widget queries (its own, else the default view's): the /doc tree and the /graph chips (SELECT, run after the graph queries in the same chain), the Overview rows of the selected thing (SELECT h r t with $this). */
  tree?: string;
  chips?: string;
  details?: string;
  /** The hides queries of the filters that fit it (SELECT ?item ?group ?label, at the end of the chain): run with it, whether on or not. */
  hides: Array<{ id: string; query: string; default: boolean }>;
  /** Over the file alone (SELECT): the ontology itself (?item ?label), and the summary's rows (?label ?count). */
  ontology?: string;
  summary?: string;
  /** The node page's sections under the Overview, in order ("panels"; inherited like a widget). */
  panels: ViewPanel[];
}

/** How a panel shows its rows: as nested rows, as the view's graph around the thing, or as a UML class diagram. */
export const PANEL_RENDERERS = ['rows', 'graph', 'uml'] as const;
export type PanelRenderer = (typeof PANEL_RENDERERS)[number];
/** How a drawn panel places its nodes: live forces, or a fixed left-to-right tree from the thing. */
export const PANEL_LAYOUTS = ['force', 'tree'] as const;
export type PanelLayout = (typeof PANEL_LAYOUTS)[number];
/** How a drawn panel names its nodes: shortened to fit the node, or each named node sized to its whole name. */
export const PANEL_LABELS = ['short', 'whole'] as const;
export type PanelLabels = (typeof PANEL_LABELS)[number];

/**
 * A node page section: its title, its renderer and its query: for rows and uml a SELECT h r t with $this over the
 * file; for graph its own draw query (run at the end of the view's chain, like the view's draw; none = the view's).
 */
export interface ViewPanel {
  title: string;
  as: PanelRenderer;
  query?: string;
  /** Its own style files (style/*.css it names): the look of a drawn panel (graph with its own query, uml). */
  style: GraphStyle;
  /** Panels with the same group are one section, with a menu to choose among them (in config order). */
  group?: string;
  /** How to read it, shown above it. */
  hint?: string;
  /** A small mark after the title (e.g. "experimental"). */
  badge?: string;
  layout: PanelLayout;
  labels: PanelLabels;
  /** A graph panel's things to draw: a SELECT ?item with $this over the file (e.g. its own axioms); none = the
   * neighbourhood. */
  scope?: string;
  /** A drawn panel's rows under its drawing: a SELECT h r t with $this over the file (e.g. Disjoint with, Used in). */
  notes?: string;
}

/**
 * A filter, on or off: CONSTRUCT queries that add to the base (`rules`, after its queries in the same chain), or a
 * SELECT whose ?item rows it hides from every widget (`hides`; switching it runs no query again).
 */
export interface PresetFilter {
  id: string;
  title: string;
  description: string;
  rules: string[];
  hides?: string;
  /** The base ids it adds to; empty = any base. */
  requires: string[];
  /** On unless the URL says otherwise. */
  default: boolean;
  /** Its own style files (style/*.css it names). */
  style: GraphStyle;
}

/** Limits for preset rules: a safety net for any rule (and for presets from the backend later). */
export const MAX_PRESET_TRIPLES = 100_000;
export const RULE_TIMEOUT_MS = 20_000;

/**
 * Why a query may not run (null = fine). SERVICE (federated query) is refused so a query never reaches the
 * network. The word is refused anywhere in the text (also in comments or strings): strict, but it cannot be
 * hidden. The query form is checked again on the result (see runPresetRules).
 */
export function checkRule(query: string, form: 'CONSTRUCT' | 'SELECT' = 'CONSTRUCT'): string | null {
  if (/\bSERVICE\b/i.test(query)) return 'SERVICE (federated queries) is not allowed, also not in comments or strings.';
  if (form === 'CONSTRUCT' && !/\bCONSTRUCT\b/i.test(query)) return 'only CONSTRUCT queries can draw a graph.';
  if (form === 'SELECT' && (isGraphQuery(query) || !/\bSELECT\b/i.test(query))) return 'only SELECT queries can fill a list.';
  return null;
}

/** An absolute IRI that cannot break out of `<…>` (no blank-node id, no query injection). */
export const isIri = (iri: string) => /^[A-Za-z][\w+.-]*:[^\s<>"{}|\\^`]*$/.test(iri);

/** A details query for one thing: `$this` (or `?this`) becomes its IRI, as SHACL pre-binds the focus node. */
export function bindThis(query: string, iri: string): string {
  if (!isIri(iri)) throw new Error(`Not an IRI: ${iri}`);
  return query.replace(/[$?]this\b/g, `<${iri}>`);
}
