/**
 * The graph look: `presets/style/*.css`, a style sheet in W3C CSS syntax with Cytoscape.js
 * properties, applied on top of the app's default look in every graph view:
 *
 *   node[kind = "class"]          { background-color: #2A4CDF; shape: ellipse; }
 *   edge[relation = "subClassOf"] { line-color: #555; line-style: dotted; }
 *
 * Element data that selectors can use (the view's draw query, h r t): nodes `kind`, `label`, `external`, `blank`,
 * `deprecated` and the query's ?flags; links `relation`, `predicate` (?r), `label`. The file comes from any repository, so only known
 * visual properties are kept, at-rules (@import, …) are refused and nothing loads a URL.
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
  'background-fill',
  'background-gradient-direction',
  'background-gradient-stop-colors',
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
  'text-wrap',
  'text-valign',
  'curve-style',
  'taxi-direction',
  'taxi-turn',
  'text-rotation',
  'target-label',
  'target-text-offset',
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
const WHOLE_KIND = /^\s*node\s*\[\s*kind\s*=\s*(['"])([\w:.-]+)\1\s*\]\s*$/;
const WHOLE_RELATION = /^\s*edge\s*\[\s*relation\s*=\s*(['"])([\w:.-]+)\1\s*\]\s*$/;

const value = (v: unknown): StyleValue | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.length <= 200 && !URL_LIKE.test(v)) return v;
  return null;
};

/** The rules of a CSS style sheet as { selector, style } entries (no nesting, no at-rules). */
export function cssRules(text: string): { entries: Array<{ selector: string; style: Record<string, string> }>; warnings: string[] } {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const entries: Array<{ selector: string; style: Record<string, string> }> = [];
  const warnings: string[] = [];
  let i = 0;
  // Index of the next `stop` character outside quotes and parentheses (or the end).
  const scan = (from: number, stop: string) => {
    let quote = '';
    let depth = 0;
    for (let j = from; j < src.length; j++) {
      const c = src[j]!;
      if (quote) quote = c === quote && src[j - 1] !== '\\' ? '' : quote;
      else if (c === '"' || c === "'") quote = c;
      else if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      else if (!depth && stop.includes(c)) return j;
    }
    return src.length;
  };
  // Index of the "}" that closes the block opening at `from` (blocks may nest, e.g. @media { node { … } }).
  const blockEnd = (from: number) => {
    let depth = 0;
    for (let j = from; j < src.length; j = scan(j + 1, '{}')) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}' && --depth === 0) return j;
    }
    return src.length;
  };
  while (i < src.length) {
    const open = scan(i, '{;@');
    const head = src.slice(i, open).trim();
    if (open >= src.length) {
      if (head) warnings.push(`"${head.slice(0, 40)}" ignored (no { … } block)`);
      break;
    }
    if (src[open] !== '{') {
      // An at-rule (@import url(…), @media …) or a stray ";": refused, up to its end.
      const end = src[open] === '@' ? scan(open, ';{') : open;
      const close = src[end] === '{' ? blockEnd(end) : end;
      if (src[open] === '@') warnings.push(`at-rules (${src.slice(open, Math.min(end, open + 30)).trim()}…) are not allowed`);
      i = close + 1;
      continue;
    }
    const close = scan(open + 1, '}');
    const style: Record<string, string> = {};
    for (const declaration of splitOutside(src.slice(open + 1, close), ';')) {
      const colon = declaration.indexOf(':');
      if (colon < 1) continue;
      const property = declaration.slice(0, colon).trim().toLowerCase();
      const raw = declaration.slice(colon + 1).replace(/!important\s*$/i, '').trim();
      style[property] = /^(["']).*\1$/s.test(raw) ? raw.slice(1, -1) : raw;
    }
    entries.push({ selector: head, style });
    i = close + 1;
  }
  return { entries, warnings };
}

/** Splits on `sep` outside quotes and parentheses. */
function splitOutside(text: string, sep: string): string[] {
  const parts: string[] = [];
  let quote = '';
  let depth = 0;
  let start = 0;
  for (let j = 0; j < text.length; j++) {
    const c = text[j]!;
    if (quote) quote = c === quote ? '' : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (!depth && c === sep) {
      parts.push(text.slice(start, j));
      start = j + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Parses and filters a style/*.css text; dropped parts come back as warnings. */
export function parseGraphStyle(text: string): { style: GraphStyle; warnings: string[] } {
  const { entries: json, warnings } = cssRules(text);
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
 * A default style sheet with style/*.css rules on top. Its state rules (selectors with `:` or `.`, e.g.
 * node:selected, node.focus) are repeated after them, so selection and focus stay visible; a style sheet's own state
 * rules (e.g. node.root) come last, so it can restyle them.
 */
export function withExtraStyle<T extends { selector: string }>(sheet: T[], extra: GraphStyleRule[]): (T | GraphStyleRule)[] {
  if (!extra.length) return sheet;
  const state = (r: { selector: string }) => /[:.]/.test(r.selector);
  return [...sheet, ...extra.filter((r) => !state(r)), ...sheet.filter(state), ...extra.filter(state)];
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
