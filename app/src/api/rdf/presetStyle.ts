/**
 * An organisation's graph look: `graph-presets/style.json`, a Cytoscape.js style sheet (JSON array of
 * { selector, style }) applied on top of the app's default look in every graph view. Element data that
 * selectors can use: nodes `kind`, `label`, `types` (rdf:type IRIs, space-separated), `external`;
 * links `relation`, `predicate` (IRI), `label`. The file comes from any repository, so only known
 * visual properties are kept and nothing that loads a URL.
 */

export type StyleValue = string | number;

export interface GraphStyleRule {
  selector: string;
  style: Record<string, StyleValue>;
}

/** Legend glyphs for rules that restyle a whole node kind or link relation. */
export interface LegendOverrides {
  nodes: Record<string, { color?: string; shape?: string }>;
  edges: Record<string, { color?: string; line?: string }>;
}

export interface GraphStyle {
  rules: GraphStyleRule[];
  legend: LegendOverrides;
}

export const EMPTY_STYLE: GraphStyle = { rules: [], legend: { nodes: {}, edges: {} } };

export const MAX_STYLE_RULES = 200;

/** Visual properties a style sheet may set (no images, no URLs, no event or layout settings). */
export const STYLE_PROPERTIES = new Set([
  'shape',
  'width',
  'height',
  'background-color',
  'background-opacity',
  'border-width',
  'border-style',
  'border-color',
  'border-opacity',
  'opacity',
  'label',
  'color',
  'font-size',
  'font-weight',
  'font-style',
  'text-opacity',
  'text-outline-color',
  'text-outline-width',
  'line-color',
  'line-style',
  'line-dash-pattern',
  'line-opacity',
  'curve-style',
  'target-arrow-shape',
  'target-arrow-color',
  'target-arrow-fill',
  'source-arrow-shape',
  'source-arrow-color',
  'source-arrow-fill',
  'arrow-scale',
  'z-index',
]);

const SELECTOR = /^\s*(node|edge)\b/;
const URL_LIKE = /url\s*\(|:\/\/|javascript:|expression\s*\(/i;
const WHOLE_KIND = /^\s*node\s*\[\s*kind\s*=\s*(['"])(\w+)\1\s*\]\s*$/;
const WHOLE_RELATION = /^\s*edge\s*\[\s*relation\s*=\s*(['"])(\w+)\1\s*\]\s*$/;

const value = (v: unknown): StyleValue | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.length <= 200 && !URL_LIKE.test(v)) return v;
  return null;
};

/** Parses and filters a style.json text; dropped parts come back as warnings. Throws when it is not a JSON array. */
export function parseGraphStyle(text: string): { style: GraphStyle; warnings: string[] } {
  const json: unknown = JSON.parse(text);
  if (!Array.isArray(json)) throw new Error('style.json must be a JSON array of { "selector", "style" } entries.');
  const warnings: string[] = [];
  if (json.length > MAX_STYLE_RULES) warnings.push(`only the first ${MAX_STYLE_RULES} entries are used`);
  const rules: GraphStyleRule[] = [];
  for (const entry of json.slice(0, MAX_STYLE_RULES) as unknown[]) {
    const { selector, style } = (entry ?? {}) as { selector?: unknown; style?: unknown };
    if (typeof selector !== 'string' || selector.length > 500 || !selector.split(',').every((s) => SELECTOR.test(s))) {
      warnings.push(`selector ${JSON.stringify(selector)} skipped (it must select node or edge)`);
      continue;
    }
    if (!style || typeof style !== 'object' || Array.isArray(style)) {
      warnings.push(`${selector}: no style object`);
      continue;
    }
    const kept: Record<string, StyleValue> = {};
    for (const [property, raw] of Object.entries(style)) {
      const v = value(raw);
      if (STYLE_PROPERTIES.has(property) && v !== null) kept[property] = v;
      else warnings.push(`${selector}: ${property} not allowed`);
    }
    if (Object.keys(kept).length) rules.push({ selector, style: kept });
  }
  return { style: { rules, legend: legendOverrides(rules) }, warnings };
}

/**
 * A default style sheet with the organisation's rules on top. Its state rules (selectors with `:` or `.`, e.g.
 * node:selected, node.focus) are repeated after them, so selection and focus stay visible.
 */
export function withExtraStyle<T extends { selector: string }>(sheet: T[], extra: GraphStyleRule[]): (T | GraphStyleRule)[] {
  if (!extra.length) return sheet;
  return [...sheet, ...extra, ...sheet.filter((r) => /[:.]/.test(r.selector))];
}

/** Glyph colours / shapes / line styles for the legend, from rules that select exactly one kind or relation. */
export function legendOverrides(rules: GraphStyleRule[]): LegendOverrides {
  const legend: LegendOverrides = { nodes: {}, edges: {} };
  const text = (v: StyleValue | undefined) => (typeof v === 'string' && !v.includes('(') ? v : undefined);
  for (const { selector, style } of rules) {
    const kind = WHOLE_KIND.exec(selector)?.[2];
    const relation = WHOLE_RELATION.exec(selector)?.[2];
    if (kind) {
      const color = text(style['background-color']);
      const shape = text(style.shape);
      legend.nodes[kind] = { ...legend.nodes[kind], ...(color && { color }), ...(shape && { shape }) };
    } else if (relation) {
      const color = text(style['line-color']);
      const line = text(style['line-style']);
      legend.edges[relation] = { ...legend.edges[relation], ...(color && { color }), ...(line && { line }) };
    }
  }
  return legend;
}
