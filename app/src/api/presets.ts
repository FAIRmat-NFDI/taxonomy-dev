import { AppError } from './errors';
import { endRuleChain, runSparql } from './rdf/sparql';
import type { GraphTriple, SelectRow } from './rdf/sparqlResult';
import { withPrefixes } from './rdf/sparqlResult';
import { parseGraphStyle, type GraphStyle } from './rdf/presetStyle';
import { bindThis, checkRule, MAX_PRESET_TRIPLES, RULE_TIMEOUT_MS, type GraphPreset } from './rdf/presets';

export interface PresetSet {
  /** The base graph (default view) presets can add to. */
  base: GraphPreset;
  /** The chips, each with the base it adds to resolved. */
  presets: GraphPreset[];
  /** Legend names of node / link kinds, by CURIE or IRI, in legend order (views/*.json "names"). */
  names: Record<string, string>;
  /** Link kinds (CURIEs) that point up a hierarchy, e.g. rdfs:subClassOf (views/*.json "hierarchy"). */
  hierarchy: string[];
  /** The look on top of the default one (style/*.css). */
  style: GraphStyle;
  /** Parts of the style files that were dropped. */
  warning: string | null;
}

/** The view files' texts by path, from the app (src/api/presets/) and later also from the ontology repository. */
export interface PresetFiles {
  /** views/*.json by file name: the UI map (which queries draw which view), combined in file-name order. */
  views: Record<string, string>;
  /** queries/**\/*.rq by path (e.g. owl/labels.rq): plain SPARQL 1.1. */
  queries: Record<string, string>;
  /** style/*.css by file name: the look, joined in file-name order (later rules win). */
  style: Record<string, string>;
}

/** Files of one preset folder by their path inside it. */
const inFolder = (files: Record<string, string>, folder: string) => Object.fromEntries(Object.entries(files).map(([path, text]) => [path.slice(path.indexOf(folder) + folder.length), text]));

export const APP_PRESET_FILES: PresetFiles = {
  views: inFolder(import.meta.glob<string>('./presets/views/*.json', { query: '?raw', import: 'default', eager: true }), '/views/'),
  queries: inFolder(import.meta.glob<string>('./presets/queries/**/*.rq', { query: '?raw', import: 'default', eager: true }), '/queries/'),
  style: inFolder(import.meta.glob<string>('./presets/style/*.css', { query: '?raw', import: 'default', eager: true }), '/style/'),
};

/** A folder's files in file-name order (10-owl.json before 20-taxonomy.json). */
const inOrder = (files: Record<string, string>) => Object.entries(files).sort(([a], [b]) => a.localeCompare(b));

const VIEW_KEYS = new Set(['id', 'title', 'description', 'default', 'hidden', 'graph', 'show', 'tree', 'chips', 'details', 'relations']);
/** Widget query files and the query form each must have. */
const WIDGETS = { tree: 'SELECT', chips: 'SELECT', details: 'CONSTRUCT', relations: 'CONSTRUCT' } as const;
const TOP_KEYS = new Set(['views', 'names', 'hierarchy']);
const isTextList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/**
 * The views of views/*.json, combined in file-name order and checked. A later file's view with the same id
 * replaces the earlier one; "names" and "hierarchy" add up. Known keys only, exactly one default view, every
 * query file present and allowed (checkRule). A view whose query list starts with all of the default view's
 * queries adds to it (`base`); its own rules are the rest. A view without its own widget query (tree, chips,
 * details, relations) uses the default view's. Errors name the file and the view.
 */
export function parseViews(files: PresetFiles): { base: GraphPreset; presets: GraphPreset[]; names: Record<string, string>; hierarchy: string[] } {
  const failIn = (file: string) => (message: string): never => {
    throw new AppError('PARSE_ERROR', `${file}: ${message}`);
  };
  const names: Record<string, string> = {};
  const hierarchy: string[] = [];
  const list: Array<{ view: Record<string, unknown>; file: string }> = [];
  for (const [name, text] of inOrder(files.views)) {
    const file = `views/${name}`;
    const fail = failIn(file);
    let doc: unknown;
    try {
      doc = JSON.parse(text);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    }
    const views = (doc as { views?: unknown })?.views ?? [];
    if (!doc || typeof doc !== 'object' || Array.isArray(doc) || Object.keys(doc).some((k) => !TOP_KEYS.has(k)) || !Array.isArray(views)) fail('expected { "views": [ … ], "names": { … }, "hierarchy": [ … ] }.');
    const ownNames = (doc as { names?: unknown }).names ?? {};
    if (typeof ownNames !== 'object' || ownNames === null || Array.isArray(ownNames) || Object.values(ownNames).some((n) => typeof n !== 'string')) fail('"names" must map CURIEs or IRIs to names.');
    Object.assign(names, ownNames);
    const ownHierarchy = (doc as { hierarchy?: unknown }).hierarchy ?? [];
    if (!isTextList(ownHierarchy)) fail('"hierarchy" must list link kinds (CURIEs).');
    for (const kind of ownHierarchy as string[]) if (!hierarchy.includes(kind)) hierarchy.push(kind);
    const seen = new Set<string>();
    (views as unknown[]).forEach((v, i) => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return fail(`view ${i + 1} is not an object.`);
      const view = v as Record<string, unknown>;
      const id = typeof view.id === 'string' ? view.id : `${i + 1}`;
      if (typeof view.id !== 'string' || !/^[A-Za-z][\w-]*$/.test(view.id)) fail(`view ${id}: "id" must be a name (letters, digits, - or _).`);
      if (seen.has(id)) fail(`view ${id}: the id is used twice.`);
      seen.add(id);
      const at = list.findIndex((x) => x.view.id === id);
      if (at >= 0) list[at] = { view, file };
      else list.push({ view, file });
    });
  }
  const parsed = list.map(({ view, file }) => {
    const name = view.id as string;
    const fail = failIn(file);
    const unknown = Object.keys(view).filter((k) => !VIEW_KEYS.has(k));
    if (unknown.length) fail(`view ${name}: unknown key ${unknown.map((k) => `"${k}"`).join(', ')}.`);
    if (typeof view.title !== 'string' || !view.title) fail(`view ${name}: "title" is missing.`);
    if (view.description !== undefined && typeof view.description !== 'string') fail(`view ${name}: "description" must be text.`);
    for (const flag of ['default', 'hidden'] as const) if (view[flag] !== undefined && typeof view[flag] !== 'boolean') fail(`view ${name}: "${flag}" must be true or false.`);
    if (view.show !== undefined && !isTextList(view.show)) fail(`view ${name}: "show" must list node kinds (CURIEs).`);
    const graph = view.graph;
    if (!Array.isArray(graph) || !graph.length || graph.some((f) => typeof f !== 'string')) fail(`view ${name}: "graph" must list its query files.`);
    const read = (path: string, form: 'CONSTRUCT' | 'SELECT' = 'CONSTRUCT') => {
      const query = Object.hasOwn(files.queries, path) ? files.queries[path] : undefined;
      if (query === undefined) return fail(`view ${name}: no query file queries/${path}.`);
      const problem = checkRule(query, form);
      if (problem) fail(`view ${name}: queries/${path}: ${problem}`);
      return query;
    };
    const rules = (graph as string[]).map((file) => read(file));
    const widgets: Pick<GraphPreset, keyof typeof WIDGETS> = {};
    for (const [key, form] of Object.entries(WIDGETS) as Array<[keyof typeof WIDGETS, 'CONSTRUCT' | 'SELECT']>) {
      if (view[key] === undefined) continue;
      if (typeof view[key] !== 'string') fail(`view ${name}: "${key}" must name one query file.`);
      widgets[key] = read(view[key] as string, form);
    }
    const preset = { id: name, title: view.title as string, description: (view.description as string | undefined) ?? '', shown: view.hidden !== true, show: (view.show as string[] | undefined) ?? [], rules, ...widgets };
    return { preset, graph: graph as string[], isDefault: view.default === true };
  });
  const defaults = parsed.filter((p) => p.isDefault);
  if (defaults.length !== 1) failIn('views')(`exactly one view needs "default": true (found ${defaults.length}).`);
  const base = defaults[0]!;
  for (const p of parsed) for (const key of Object.keys(WIDGETS) as Array<keyof typeof WIDGETS>) p.preset[key] ??= base.preset[key];
  const addsToBase = (graph: string[]) => graph.length > base.graph.length && base.graph.every((f, i) => graph[i] === f);
  return {
    names,
    hierarchy,
    base: base.preset,
    presets: parsed
      .filter((p) => p !== base)
      .map((p) => (addsToBase(p.graph) ? { ...p.preset, rules: p.preset.rules.slice(base.graph.length), base: base.preset } : p.preset)),
  };
}

/**
 * The graph views: views/*.json (the UI map), their queries (queries/**\/*.rq, plain SPARQL) and the look
 * (style/*.css), all in src/api/presets/ and reviewed like the rest of the app.
 */
export async function loadPresets(files: PresetFiles = APP_PRESET_FILES): Promise<PresetSet> {
  const { base, presets, names, hierarchy } = parseViews(files);
  // Each style file is checked on its own (warnings name it); their rules are joined in order, so later ones win.
  const style: GraphStyle = { rules: [], legend: { nodes: {}, edges: {} } };
  const warnings: string[] = [];
  for (const [name, text] of inOrder(files.style)) {
    const own = parseGraphStyle(text);
    style.rules.push(...own.style.rules);
    for (const part of ['nodes', 'edges'] as const) for (const [kind, look] of Object.entries(own.style.legend[part])) style.legend[part][kind] = { ...style.legend[part][kind], ...look };
    if (own.warnings.length) warnings.push(`style/${name}: ${own.warnings.join('; ')}`);
  }
  return { base, presets, names, hierarchy, style, warning: warnings.length ? warnings.join(' · ') : null };
}

let chains = 0;

/**
 * Runs preset rules in order over a file version (SPARQL worker), as one chain: each rule also sees the triples
 * of the rules before it. Returns each rule's triples, then the rows of each `selects` query, run at the end of
 * the same chain (so a widget lists what the view drew). Safety net: CONSTRUCT rules and SELECT widgets only, no
 * SERVICE (no network calls), a time limit per query and a triple cap.
 */
export async function runPresetRules(
  rules: string[],
  text: string,
  version: string,
  prefixes: Record<string, string>,
  selects: string[] = [],
): Promise<{ perRule: GraphTriple[][]; tables: SelectRow[][] }> {
  const perRule: GraphTriple[][] = [];
  const tables: SelectRow[][] = [];
  let total = 0;
  const chain = `run-${chains++}`;
  try {
    for (const [i, rule] of rules.entries()) {
      const problem = checkRule(rule);
      if (problem) throw new AppError('PARSE_ERROR', `Rule ${i + 1}: ${problem}`);
      const result = await runSparql(text, version, withPrefixes(rule, prefixes), RULE_TIMEOUT_MS, chain);
      if (result.kind !== 'construct') throw new AppError('PARSE_ERROR', `Rule ${i + 1}: only CONSTRUCT queries can draw a graph.`);
      perRule.push(result.triples);
      total += result.triples.length;
      if (total > MAX_PRESET_TRIPLES) throw new AppError('PARSE_ERROR', `More than ${MAX_PRESET_TRIPLES.toLocaleString('en')} triples: too many to draw.`);
    }
    for (const [i, query] of selects.entries()) {
      const problem = checkRule(query, 'SELECT');
      if (problem) throw new AppError('PARSE_ERROR', `List query ${i + 1}: ${problem}`);
      const result = await runSparql(text, version, withPrefixes(query, prefixes), RULE_TIMEOUT_MS, chain);
      if (result.kind !== 'select') throw new AppError('PARSE_ERROR', `List query ${i + 1}: only SELECT queries can fill a list.`);
      tables.push(result.table);
    }
  } finally {
    endRuleChain(chain);
  }
  return { perRule, tables };
}

/** A view's details or relations query for one thing ($this = its IRI), over the file: the triples it returns. */
export async function runDetails(query: string, iri: string, text: string, version: string, prefixes: Record<string, string>): Promise<GraphTriple[]> {
  const problem = checkRule(query);
  if (problem) throw new AppError('PARSE_ERROR', `Query for the selected thing: ${problem}`);
  const result = await runSparql(text, version, withPrefixes(bindThis(query, iri), prefixes), RULE_TIMEOUT_MS);
  if (result.kind !== 'construct') throw new AppError('PARSE_ERROR', 'Query for the selected thing: only CONSTRUCT queries are allowed.');
  return result.triples;
}

/**
 * A view's relations query for one thing, and what its anonymous values say: `closure` holds the blank-node
 * triples of the thing's DESCRIBE (Oxigraph: its concise bounded description, blank nodes followed to the end).
 */
export async function runRelations(query: string, iri: string, text: string, version: string, prefixes: Record<string, string>): Promise<{ triples: GraphTriple[]; closure: GraphTriple[] }> {
  const triples = await runDetails(query, iri, text, version, prefixes);
  const described = await runSparql(text, version, bindThis('DESCRIBE $this', iri), RULE_TIMEOUT_MS);
  const closure = described.kind === 'construct' ? described.triples.filter((t) => t.subject !== iri) : [];
  return { triples, closure };
}
