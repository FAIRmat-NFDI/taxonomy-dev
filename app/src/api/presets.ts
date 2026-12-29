import { AppError, isAppError } from './errors';
import { getFile, getPublicFile, listTree } from './github/repository';
import type { LoadedSource } from './ontology';
import type { ReadMode } from './types';
import { endRuleChain, runSparql } from './rdf/sparql';
import { DEFAULT_MAP, type ColumnMap } from './rdf/graph';
import type { FacetConfig } from './rdf/facets';
import type { GraphTriple, SelectRow } from './rdf/sparqlResult';
import { parseGraphStyle, type GraphStyle } from './rdf/presetStyle';
import { bindThis, checkRule, MAX_PRESET_TRIPLES, RULE_TIMEOUT_MS, type GraphPreset } from './rdf/presets';

export interface PresetSet {
  /** The base graph (default view) presets can add to. */
  base: GraphPreset;
  /** The chips, each with the base it adds to resolved. */
  presets: GraphPreset[];
  /** The look on top of the default one (style/*.css). */
  style: GraphStyle;
  /** Parts of the style files that were dropped. */
  warning: string | null;
}

/** The view files' texts by path: the app's (src/api/presets/) or the ontology repository's (presets/ next to main.ttl). */
export interface PresetFiles {
  /** views/*.json by file name: the UI map (which queries draw which view), combined in file-name order. */
  views: Record<string, string>;
  /** queries/**\/*.rq by path (e.g. owl/labels.rq): plain SPARQL 1.1. */
  queries: Record<string, string>;
  /** style/*.css by file name: the look, joined in file-name order (later rules win). */
  style: Record<string, string>;
  /** Where the files are, for messages: none = the app, e.g. "presets/" = the ontology repository. */
  from?: string;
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

const VIEW_KEYS = new Set(['id', 'title', 'description', 'default', 'hidden', 'graph', 'show', 'map', 'draw', 'labels', 'tree', 'chips', 'details', 'relations', 'facets', 'facetsOff', 'facetColumns', 'ontology', 'summary']);
/** Widget query files and the query form each must have. */
const WIDGETS = { draw: 'SELECT', labels: 'SELECT', tree: 'SELECT', chips: 'SELECT', details: 'SELECT', relations: 'SELECT', facets: 'SELECT', ontology: 'SELECT', summary: 'SELECT' } as const;
const TOP_KEYS = new Set(['views']);
const isTextList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/**
 * The views of views/*.json, combined in file-name order and checked. A later file's view with the same id
 * replaces the earlier one. Known keys only, exactly one default view, every
 * query file present and allowed (checkRule). A view whose query list starts with all of the default view's
 * queries adds to it (`base`); its own rules are the rest. A view without its own widget query (tree, chips,
 * details, relations) uses the default view's. Errors name the file and the view.
 */
export function parseViews(
  app: PresetFiles,
  repo: PresetFiles | null = null,
): { base: GraphPreset; presets: GraphPreset[]; warnings: string[] } {
  const failIn = (file: string) => (message: string): never => {
    throw new AppError('PARSE_ERROR', `${file}: ${message}`);
  };
  const layers = repo ? [app, repo] : [app];
  // A query path resolves in the repository first, then in the app.
  const queries: Record<string, string> = Object.assign({}, ...layers.map((l) => l.queries));
  const where = (path: string) => `${(repo && Object.hasOwn(repo.queries, path) ? repo.from : app.from) ?? ''}queries/${path}`;
  const warnings: string[] = [];
  const list: Array<{ view: Record<string, unknown>; file: string }> = [];
  for (const layer of layers) for (const [name, text] of inOrder(layer.views)) {
    const file = `${layer.from ?? ''}views/${name}`;
    const fail = failIn(file);
    let doc: unknown;
    try {
      doc = JSON.parse(text);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    }
    const views = (doc as { views?: unknown })?.views ?? [];
    if (!doc || typeof doc !== 'object' || Array.isArray(doc) || Object.keys(doc).some((k) => !TOP_KEYS.has(k)) || !Array.isArray(views)) fail('expected { "views": [ … ] }.');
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
  if (repo) warnings.push(...addLoneQueries(repo, list));
  const parsed = list.map(({ view, file }) => {
    const name = view.id as string;
    const fail = failIn(file);
    const unknown = Object.keys(view).filter((k) => !VIEW_KEYS.has(k));
    if (unknown.length) fail(`view ${name}: unknown key ${unknown.map((k) => `"${k}"`).join(', ')}.`);
    if (typeof view.title !== 'string' || !view.title) fail(`view ${name}: "title" is missing.`);
    if (view.description !== undefined && typeof view.description !== 'string') fail(`view ${name}: "description" must be text.`);
    for (const flag of ['default', 'hidden'] as const) if (view[flag] !== undefined && typeof view[flag] !== 'boolean') fail(`view ${name}: "${flag}" must be true or false.`);
    if (view.show !== undefined && !isTextList(view.show)) fail(`view ${name}: "show" must list node kinds.`);
    const map = (view.map ?? {}) as Record<string, unknown>;
    if (typeof map !== 'object' || Array.isArray(map) || Object.entries(map).some(([k, v]) => !Object.hasOwn(DEFAULT_MAP, k) || typeof v !== 'string' || !/^\w+$/.test(v)))
      fail(`view ${name}: "map" names draw-query columns: ${Object.keys(DEFAULT_MAP).map((k) => `"${k}"`).join(', ')} → a column name.`);
    if (view.facetsOff !== undefined && !isTextList(view.facetsOff)) fail(`view ${name}: "facetsOff" must list chip labels.`);
    const facetColumns = (view.facetColumns ?? {}) as Record<string, unknown>;
    const isColumn = (v: unknown) => {
      const c = v as { title?: unknown; varies?: unknown; default?: unknown };
      return !!v && typeof v === 'object' && typeof c.title === 'string' && isTextList(c.varies) && (c.default === undefined || typeof c.default === 'string') && Object.keys(v).every((k) => ['title', 'varies', 'default'].includes(k));
    };
    if (typeof facetColumns !== 'object' || Array.isArray(facetColumns) || Object.entries(facetColumns).some(([k, v]) => !/^\w+$/.test(k) || !isColumn(v)))
      fail(`view ${name}: "facetColumns" maps a row column to { "title": …, "varies": [the columns that change with it], "default": … }.`);
    const graph = view.graph;
    if (!Array.isArray(graph) || !graph.length || graph.some((f) => typeof f !== 'string')) fail(`view ${name}: "graph" must list its query files.`);
    const read = (path: string, form: 'CONSTRUCT' | 'SELECT' = 'CONSTRUCT') => {
      const query = Object.hasOwn(queries, path) ? queries[path] : undefined;
      if (query === undefined) return fail(`view ${name}: no query file ${where(path)}.`);
      const problem = checkRule(query, form);
      if (problem) fail(`view ${name}: ${where(path)}: ${problem}`);
      return query;
    };
    const rules = (graph as string[]).map((file) => read(file));
    const widgets: Pick<GraphPreset, keyof typeof WIDGETS> = {};
    for (const [key, form] of Object.entries(WIDGETS) as Array<[keyof typeof WIDGETS, 'CONSTRUCT' | 'SELECT']>) {
      if (view[key] === undefined) continue;
      if (typeof view[key] !== 'string') fail(`view ${name}: "${key}" must name one query file.`);
      widgets[key] = read(view[key] as string, form);
    }
    const columns: ColumnMap = { ...DEFAULT_MAP, ...(map as Partial<ColumnMap>) };
    const preset = { id: name, title: view.title as string, description: (view.description as string | undefined) ?? '', shown: view.hidden !== true, show: (view.show as string[] | undefined) ?? [], rules, ...(view.map ? { map: columns } : {}), ...widgets, facetConfig: { off: (view.facetsOff as string[] | undefined) ?? [], columns: facetColumns as FacetConfig['columns'] } };
    return { preset, graph: graph as string[], ownFacets: { off: view.facetsOff !== undefined, columns: view.facetColumns !== undefined }, isDefault: view.default === true, file };
  });
  const defaults = parsed.filter((p) => p.isDefault);
  if (defaults.length !== 1) failIn('views')(`exactly one view needs "default": true (found ${defaults.length}).`);
  const base = defaults[0]!;
  // Without a draw query the graph would stay empty without a word.
  if (!base.preset.draw) failIn(base.file)(`view ${base.preset.id}: the default view needs "draw" (the query that draws its graph).`);
  for (const p of parsed) {
    // The map goes with the draw query: a view that draws with the default view's query reads its columns the same way.
    if (!p.preset.draw && !p.preset.map && base.preset.map) p.preset.map = base.preset.map;
    for (const key of Object.keys(WIDGETS) as Array<keyof typeof WIDGETS>) p.preset[key] ??= base.preset[key];
    p.preset.facetConfig = { off: p.ownFacets.off ? p.preset.facetConfig.off : base.preset.facetConfig.off, columns: p.ownFacets.columns ? p.preset.facetConfig.columns : base.preset.facetConfig.columns };
  }
  const addsToBase = (graph: string[]) => graph.length > base.graph.length && base.graph.every((f, i) => graph[i] === f);
  return {
    warnings,
    base: base.preset,
    presets: parsed
      .filter((p) => p !== base)
      .map((p) => (addsToBase(p.graph) ? { ...p.preset, rules: p.preset.rules.slice(base.graph.length), base: base.preset } : p.preset)),
  };
}

/**
 * A repository query that no view names (e.g. a lone presets/nomad-signal.rq) becomes a view that adds to the
 * default view: the id and title from the file name, the description from a first `# comment` line. A query
 * that is not allowed is skipped, with a warning.
 */
function addLoneQueries(repo: PresetFiles, list: Array<{ view: Record<string, unknown>; file: string }>): string[] {
  const warnings: string[] = [];
  const named = new Set(list.flatMap(({ view }) => [view.graph, ...Object.keys(WIDGETS).map((k) => view[k])].flat()));
  const base = list.find(({ view }) => view.default === true)?.view;
  for (const [path, text] of inOrder(repo.queries)) {
    if (named.has(path)) continue;
    const file = `${repo.from ?? ''}${path}`;
    const stem = path.replace(/^.*\//, '').replace(/\.rq$/, '');
    const id = /^[A-Za-z]/.test(stem) ? stem.replace(/[^\w-]/g, '-') : `q-${stem.replace(/[^\w-]/g, '-')}`;
    const problem = checkRule(text);
    if (problem) warnings.push(`${file}: ${problem}`);
    else if (!base || !Array.isArray(base.graph)) warnings.push(`${file}: no default view to add to.`);
    else if (list.some(({ view }) => view.id === id)) warnings.push(`${file}: not used, a view "${id}" exists already.`);
    else {
      const description = /^\s*#\s*(.+)/.exec(text)?.[1]?.trim() ?? '';
      list.push({ view: { id, title: stem.replace(/[-_]+/g, ' '), description, graph: [...(base.graph as string[]), path] }, file });
    }
  }
  return warnings;
}

/**
 * The graph views: views/*.json (the UI map), their queries (queries/**\/*.rq, plain SPARQL) and the look
 * (style/*.css): the app's own (src/api/presets/), then the ontology repository's `repo` on top. When the
 * repository's files do not fit together (e.g. a view names a missing or refused query), they are not used and
 * the warning says why. `notes`: warnings from reading them.
 */
export async function loadPresets(files: PresetFiles = APP_PRESET_FILES, repo: PresetFiles | null = null, notes: string[] = []): Promise<PresetSet> {
  const warnings = [...notes];
  let used = repo;
  let views: ReturnType<typeof parseViews>;
  try {
    views = parseViews(files, repo);
  } catch (e) {
    if (!repo) throw e;
    warnings.push(`The ontology repository's presets are not used: ${e instanceof Error ? e.message : String(e)}`);
    used = null;
    views = parseViews(files);
  }
  const { base, presets } = views;
  warnings.push(...views.warnings);
  // Each style file is checked on its own (warnings name it); their rules are joined in order, so later ones win.
  const style: GraphStyle = { rules: [], legend: { nodes: {}, edges: {} } };
  for (const layer of used ? [files, used] : [files]) for (const [name, text] of inOrder(layer.style)) {
    const own = parseGraphStyle(text);
    style.rules.push(...own.style.rules);
    for (const part of ['nodes', 'edges'] as const) for (const [kind, look] of Object.entries(own.style.legend[part])) style.legend[part][kind] = { ...style.legend[part][kind], ...look };
    if (own.warnings.length) warnings.push(`${layer.from ?? ''}style/${name}: ${own.warnings.join('; ')}`);
  }
  return { base, presets, style, warning: warnings.length ? warnings.join(' · ') : null };
}

/** Largest repository preset file, and most files, the app reads. */
export const MAX_PRESET_FILE = 256 * 1024;
export const MAX_PRESET_FILES = 100;

/** Where a file of the repository's presets/ folder goes: views/*.json, style/*.css, any other .rq (queries/ dropped from its path). */
function placeOf(rel: string): ['views' | 'style' | 'queries', string] | null {
  if (/^views\/[^/]+\.json$/.test(rel)) return ['views', rel.slice('views/'.length)];
  if (/^style\/[^/]+\.css$/.test(rel)) return ['style', rel.slice('style/'.length)];
  if (rel.endsWith('.rq') && !/^(views|style)\//.test(rel)) return ['queries', rel.replace(/^queries\//, '')];
  return null;
}

/**
 * The ontology repository's own presets: the `presets/` folder next to the ontology file, on the same commit (one
 * listing request, then each file; pinned to the commit when anonymous). All three folders are optional, and a
 * lone `.rq` is enough. null = the repository has none. A file that cannot be read is skipped, with a warning.
 */
export async function readRepositoryPresets(source: LoadedSource, read: ReadMode): Promise<{ files: PresetFiles | null; warnings: string[] }> {
  if (read === 'anonymous' && !source.commit) return { files: null, warnings: [] }; // anonymous reads are pinned to a commit
  const folder = `${source.path.includes('/') ? source.path.replace(/[^/]*$/, '') : ''}presets/`;
  const ref = source.commit ?? source.branch;
  let tree: Awaited<ReturnType<typeof listTree>>;
  try {
    tree = await listTree(ref);
  } catch (e) {
    if (isAppError(e) && e.code === 'NOT_FOUND') return { files: null, warnings: [] };
    return { files: null, warnings: [`The ontology repository's ${folder} could not be listed: ${e instanceof Error ? e.message : String(e)}`] };
  }
  const wanted = tree.filter((e) => e.path.startsWith(folder) && placeOf(e.path.slice(folder.length)));
  if (!wanted.length) return { files: null, warnings: [] };
  const warnings: string[] = [];
  if (wanted.length > MAX_PRESET_FILES) warnings.push(`${folder}: more than ${MAX_PRESET_FILES} files, only the first ${MAX_PRESET_FILES} are used.`);
  const files: PresetFiles = { views: {}, queries: {}, style: {}, from: folder };
  await Promise.all(
    wanted.slice(0, MAX_PRESET_FILES).map(async ({ path, size }) => {
      if (size > MAX_PRESET_FILE) return warnings.push(`${path}: larger than ${MAX_PRESET_FILE / 1024} KB, not used.`);
      try {
        const file = read === 'anonymous' ? await getPublicFile(path, source.commit!, source.branch) : await getFile(path, ref);
        const [kind, key] = placeOf(path.slice(folder.length))!;
        files[kind][key] = file.content;
      } catch (e) {
        warnings.push(`${path}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }),
  );
  return { files, warnings: warnings.sort() };
}

/** The views for a loaded ontology: the app's, with its repository's presets/ on top. No source = the app's only. */
export async function loadPresetsFor(source: LoadedSource | null, read: ReadMode | null): Promise<PresetSet> {
  if (!source || !read) return loadPresets();
  const { files, warnings } = await readRepositoryPresets(source, read);
  return loadPresets(APP_PRESET_FILES, files, warnings);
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
      const result = await runSparql(text, version, rule, RULE_TIMEOUT_MS, chain);
      if (result.kind !== 'construct') throw new AppError('PARSE_ERROR', `Rule ${i + 1}: only CONSTRUCT queries can build a view.`);
      perRule.push(result.triples);
      total += result.triples.length;
      if (total > MAX_PRESET_TRIPLES) throw new AppError('PARSE_ERROR', `More than ${MAX_PRESET_TRIPLES.toLocaleString('en')} triples: too many to draw.`);
    }
    for (const [i, query] of selects.entries()) {
      const problem = checkRule(query, 'SELECT');
      if (problem) throw new AppError('PARSE_ERROR', `List query ${i + 1}: ${problem}`);
      const result = await runSparql(text, version, query, RULE_TIMEOUT_MS, chain);
      if (result.kind !== 'select') throw new AppError('PARSE_ERROR', `List query ${i + 1}: only SELECT queries can fill a list.`);
      tables.push(result.table);
    }
  } finally {
    endRuleChain(chain);
  }
  return { perRule, tables };
}

/** A view's h r t query for one thing ($this = its IRI; details, relations): its rows, raw. */
export async function runForThing(query: string, iri: string, text: string, version: string): Promise<SelectRow[]> {
  const problem = checkRule(query, 'SELECT');
  if (problem) throw new AppError('PARSE_ERROR', `Query for the selected thing: ${problem}`);
  const result = await runSparql(text, version, bindThis(query, iri), RULE_TIMEOUT_MS);
  if (result.kind !== 'select') throw new AppError('PARSE_ERROR', 'Query for the selected thing: only SELECT queries are allowed.');
  return result.table;
}

/** A view's SELECT query over the file alone (not the view's chain): its rows. */
export async function runSelect(query: string, text: string, version: string): Promise<SelectRow[]> {
  const problem = checkRule(query, 'SELECT');
  if (problem) throw new AppError('PARSE_ERROR', `Query over the file: ${problem}`);
  const result = await runSparql(text, version, query, RULE_TIMEOUT_MS);
  if (result.kind !== 'select') throw new AppError('PARSE_ERROR', 'Query over the file: only SELECT queries are allowed.');
  return result.table;
}
