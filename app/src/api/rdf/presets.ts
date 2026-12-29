/**
 * A graph view (preset): how the graph renders, as SPARQL 1.1 CONSTRUCT queries whose output triples (h r t)
 * are the links to draw. Declared in `presets/views.json`, with its queries as plain `.rq` files in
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
}

/** Limits for preset rules: a safety net for any rule (and for presets from the backend later). */
export const MAX_PRESET_TRIPLES = 100_000;
export const RULE_TIMEOUT_MS = 20_000;

/**
 * Why a rule may not run (null = fine). SERVICE (federated query) is refused so a rule never reaches the
 * network. The word is refused anywhere in the text (also in comments or strings): strict, but it cannot be
 * hidden. The query kind is checked again on the result (see runPresetRules).
 */
export function checkRule(query: string): string | null {
  if (/\bSERVICE\b/i.test(query)) return 'SERVICE (federated queries) is not allowed, also not in comments or strings.';
  if (!/\bCONSTRUCT\b/i.test(query)) return 'only CONSTRUCT queries can draw a graph.';
  return null;
}
