import { isGraphQuery } from './sparqlResult';

/**
 * A graph view (preset): how the graph renders, as SPARQL 1.1 CONSTRUCT queries whose output triples (h r t)
 * are the links to draw. Declared in `presets/views/*.json`, with its queries as plain `.rq` files in
 * `presets/queries/` (see presets/README.md).
 */
export interface GraphPreset {
  id: string;
  title: string;
  description: string;
  /** In the chip row; otherwise listed behind the "+N" chip ("hidden": true). */
  shown: boolean;
  /** Node kinds (CURIEs) the legend starts with ("show"); empty = every kind it draws. */
  show: string[];
  /** Its own CONSTRUCT queries, in order (after the base's, if it adds to the base). */
  rules: string[];
  /** The default view it adds to: its query list starts with all of the default view's queries. */
  base?: GraphPreset;
  /** Widget queries (its own, else the default view's): the /doc tree and the /graph chips (SELECT, run after the graph queries in the same chain), the Overview rows of the selected thing (CONSTRUCT with $this). */
  tree?: string;
  chips?: string;
  details?: string;
  /** Deprecated things (SELECT ?item, run after the graph queries in the same chain): hidden unless "Show deprecated". */
  deprecated?: string;
  /** Over the file alone (SELECT): the ontology itself (?item ?label), and the summary's rows (?label ?count). */
  ontology?: string;
  summary?: string;
  /** The Relations section of the selected thing (CONSTRUCT with $this); anonymous values open with their DESCRIBE closure. */
  relations?: string;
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
