import { config } from '@/config';
import { AppError, isAppError } from './errors';
import { getFile, getPublicFile, listTree } from './github/repository';
import type { LoadedSource } from './ontology';
import type { ReadMode } from './types';
import { endRuleChain, runSparql } from './rdf/sparql';
import { DEFAULT_MAP, type ColumnMap } from './rdf/graph';
import type { GraphTriple, SelectRow } from './rdf/sparqlResult';
import { parseGraphStyle, type GraphStyle } from './rdf/presetStyle';
import { bindThis, checkRule, MAX_PRESET_TRIPLES, PANEL_LABELS, PANEL_LAYOUTS, PANEL_RENDERERS, RULE_TIMEOUT_MS, type GraphPreset, type PresetFilter, type ViewPanel } from './rdf/presets';

export interface PresetSet {
  /** The default base: shown when none is selected. */
  base: GraphPreset;
  /** Every base, the default first: one at a time draws the views (?view=). */
  bases: GraphPreset[];
  /** Filters that add to a base, each on or off (?with=). */
  filters: PresetFilter[];
  /** What was dropped or not used (style rules, refused repository files), for a warning. */
  warning: string | null;
}

/** The preset files' texts by path: the app's (src/api/presets/) or the ontology repository's (presets/ next to main.ttl). */
export interface PresetFiles {
  /** views/*.json by file name: the bases and the filters, combined in file-name order. */
  views: Record<string, string>;
  /** .rq files by their path in the presets folder (e.g. base/owl/labels.rq): plain SPARQL 1.1. */
  queries: Record<string, string>;
  /** style/*.css by file name: the look of a base or filter that names it, or of every view when none does. */
  style: Record<string, string>;
  /** Where the files are, for messages: none = the app, e.g. "presets/" = the ontology repository. */
  from?: string;
}

/** Files of one preset folder by their path inside it. */
const inFolder = (files: Record<string, string>, folder: string) => Object.fromEntries(Object.entries(files).map(([path, text]) => [path.slice(path.indexOf(folder) + folder.length), text]));

export const APP_PRESET_FILES: PresetFiles = {
  views: inFolder(import.meta.glob<string>('./presets/views/*.json', { query: '?raw', import: 'default', eager: true }), '/views/'),
  queries: inFolder(import.meta.glob<string>('./presets/{base,filters}/**/*.rq', { query: '?raw', import: 'default', eager: true }), '/presets/'),
  style: inFolder(import.meta.glob<string>('./presets/style/*.css', { query: '?raw', import: 'default', eager: true }), '/style/'),
};

/** A folder's files in file-name order (10-owl.json before 20-taxonomy.json). */
const inOrder = (files: Record<string, string>) => Object.entries(files).sort(([a], [b]) => a.localeCompare(b));

const BASE_KEYS = new Set(['id', 'title', 'description', 'default', 'hidden', 'graph', 'show', 'map', 'style', 'draw', 'details', 'panels', 'ontology', 'summary']);
const FILTER_KEYS = new Set(['id', 'title', 'description', 'default', 'graph', 'hides', 'requires', 'style']);
/** Widget query files and the query form each must have. */
const WIDGETS = { draw: 'SELECT', details: 'SELECT', ontology: 'SELECT', summary: 'SELECT' } as const;
const TOP_KEYS = new Set(['bases', 'filters']);
/** Keys of old views files: these widgets are the base's draw rows now (derive.ts). */
const DERIVED = ['labels', 'tree', 'chips'];
const PANEL_KEYS = new Set(['title', 'as', 'query', 'style', 'group', 'hint', 'badge', 'layout', 'labels', 'scope', 'notes']);
/** A base's panels as written (only the lists of objects: parseViews checks the rest). */
const panelsOf = (view: Record<string, unknown>) => (Array.isArray(view.panels) ? (view.panels as unknown[]).filter((p): p is Record<string, unknown> => !!p && typeof p === 'object') : []);
const isTextList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

type Kind = 'bases' | 'filters';
type Entry = { view: Record<string, unknown>; file: string };

/** Style sheets joined in order: later rules win, as in CSS. */
export function joinStyles(styles: GraphStyle[]): GraphStyle {
  const out: GraphStyle = { rules: [], legend: { nodes: {}, edges: {} } };
  for (const s of styles) {
    out.rules.push(...s.rules);
    for (const part of ['nodes', 'edges'] as const) for (const [kind, look] of Object.entries(s.legend[part])) out.legend[part][kind] = { ...out.legend[part][kind], ...look };
  }
  return out;
}

/**
 * The bases and filters of views/*.json, combined in file-name order and checked. A later file's entry with the
 * same id replaces the earlier one. Known keys only, exactly one default base, every query file present and allowed
 * (checkRule), every style file present. A base without its own widget query (draw, details, …), panels, map
 * or style uses the default base's. A filter adds queries (`graph`) or hides things (`hides`); its `requires` names
 * the bases it fits (none = any).
 * Errors name the file and the entry.
 */
export function parseViews(app: PresetFiles, repo: PresetFiles | null = null): { base: GraphPreset; bases: GraphPreset[]; filters: PresetFilter[]; warnings: string[] } {
  const failIn = (file: string) => (message: string): never => {
    throw new AppError('PARSE_ERROR', `${file}: ${message}`);
  };
  const layers = repo ? [app, repo] : [app];
  // A query or style path resolves in the repository first, then in the app.
  const queries: Record<string, string> = Object.assign({}, ...layers.map((l) => l.queries));
  const styles: Record<string, string> = Object.assign({}, ...layers.map((l) => l.style));
  const owner = (kind: 'queries' | 'style', path: string) => (repo && Object.hasOwn(repo[kind], path) ? repo.from : app.from) ?? '';
  const where = (path: string) => `${owner('queries', path)}${path}`;
  const warnings: string[] = [];
  const lists: Record<Kind, Entry[]> = { bases: [], filters: [] };
  for (const layer of layers) for (const [name, text] of inOrder(layer.views)) {
    const file = `${layer.from ?? ''}views/${name}`;
    const fail = failIn(file);
    let doc: unknown;
    try {
      doc = JSON.parse(text);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc) || Object.keys(doc).some((k) => !TOP_KEYS.has(k))) fail('expected { "bases": [ … ], "filters": [ … ] }.');
    const seen = new Set<string>();
    for (const kind of ['bases', 'filters'] as const) {
      const entries = (doc as Record<string, unknown>)[kind] ?? [];
      if (!Array.isArray(entries)) fail(`"${kind}" must be a list.`);
      (entries as unknown[]).forEach((v, i) => {
        if (!v || typeof v !== 'object' || Array.isArray(v)) return fail(`${kind} ${i + 1} is not an object.`);
        const view = v as Record<string, unknown>;
        const id = typeof view.id === 'string' ? view.id : `${i + 1}`;
        if (typeof view.id !== 'string' || !/^[A-Za-z][\w-]*$/.test(view.id)) fail(`${id}: "id" must be a name (letters, digits, - or _).`);
        if (seen.has(id)) fail(`${id}: the id is used twice.`);
        seen.add(id);
        const at = lists[kind].findIndex((x) => x.view.id === id);
        if (at >= 0) lists[kind][at] = { view, file };
        else lists[kind].push({ view, file });
      });
    }
  }
  if (repo) warnings.push(...addLoneQueries(repo, lists));

  // Style files: checked once each (warnings name them); a file no entry names is the look of every view.
  const named = new Set(
    [...lists.bases, ...lists.filters].flatMap(({ view }) => [view.style, ...panelsOf(view).map((p) => p.style)].flatMap((s) => (isTextList(s) ? s : []))),
  );
  const looks = new Map<string, GraphStyle>();
  for (const [name, text] of inOrder(styles)) {
    const own = parseGraphStyle(text);
    looks.set(name, own.style);
    if (own.warnings.length) warnings.push(`${owner('style', name)}style/${name}: ${own.warnings.join('; ')}`);
  }
  const everyView = [...looks].filter(([name]) => !named.has(name)).map(([, look]) => look);

  // The checks both kinds share.
  const common = (view: Record<string, unknown>, file: string, keys: Set<string>) => {
    const name = view.id as string;
    const fail = (message: string) => failIn(file)(`${name}: ${message}`);
    const derived = keys === BASE_KEYS ? DERIVED.filter((k) => Object.hasOwn(view, k)) : [];
    if (derived.length) fail(`${derived.map((k) => `"${k}"`).join(', ')}: the tree, the chips and the names come from the base's draw rows now (the ?group column, presets/README.md): remove it.`);
    const unknown = Object.keys(view).filter((k) => !keys.has(k));
    if (unknown.length) fail(`unknown key ${unknown.map((k) => `"${k}"`).join(', ')}.`);
    if (typeof view.title !== 'string' || !view.title) fail('"title" is missing.');
    if (view.description !== undefined && typeof view.description !== 'string') fail('"description" must be text.');
    for (const flag of ['default', 'hidden'] as const) if (view[flag] !== undefined && typeof view[flag] !== 'boolean') fail(`"${flag}" must be true or false.`);
    // A base may have no queries of its own (e.g. the raw RDF base); a filter adds some or hides things.
    const graph = view.graph ?? (keys === FILTER_KEYS ? [] : undefined);
    if (!Array.isArray(graph) || graph.some((f) => typeof f !== 'string')) fail('"graph" must list its query files.');
    const read = (path: string, form: 'CONSTRUCT' | 'SELECT' = 'CONSTRUCT') => {
      const query = Object.hasOwn(queries, path) ? queries[path] : undefined;
      if (query === undefined) return fail(`no query file ${where(path)}.`);
      const problem = checkRule(query, form);
      if (problem) fail(`${where(path)}: ${problem}`);
      return query;
    };
    if (view.style !== undefined && !isTextList(view.style)) fail('"style" must list style files.');
    for (const s of (view.style as string[] | undefined) ?? []) if (!looks.has(s)) fail(`no style file style/${s}.`);
    const lookOf = (style: string[]) => joinStyles(style.map((s) => looks.get(s)!));
    const look = view.style ? lookOf(view.style as string[]) : null;
    return { name, fail, read, rules: (graph as string[]).map((f) => read(f)), look, lookOf };
  };

  const parsed = lists.bases.map(({ view, file }) => {
    const { name, fail, read, rules, look, lookOf } = common(view, file, BASE_KEYS);
    if (view.show !== undefined && !isTextList(view.show)) fail('"show" must list node kinds.');
    const map = (view.map ?? {}) as Record<string, unknown>;
    if (typeof map !== 'object' || Array.isArray(map) || Object.entries(map).some(([k, v]) => !Object.hasOwn(DEFAULT_MAP, k) || typeof v !== 'string' || !/^\w+$/.test(v)))
      fail(`"map" names draw-query columns: ${Object.keys(DEFAULT_MAP).map((k) => `"${k}"`).join(', ')} → a column name.`);
    const widgets: Pick<GraphPreset, keyof typeof WIDGETS> = {};
    for (const [key, form] of Object.entries(WIDGETS) as Array<[keyof typeof WIDGETS, 'CONSTRUCT' | 'SELECT']>) {
      if (view[key] === undefined) continue;
      if (typeof view[key] !== 'string') fail(`"${key}" must name one query file.`);
      widgets[key] = read(view[key] as string, form);
    }
    if (view.panels !== undefined && !Array.isArray(view.panels)) fail('"panels" must be a list.');
    const panels = ((view.panels as unknown[] | undefined) ?? []).map((v, i): ViewPanel => {
      const at = `panel ${i + 1}`;
      if (!v || typeof v !== 'object' || Array.isArray(v)) return fail(`${at} is not an object.`);
      const p = v as Record<string, unknown>;
      const unknown = Object.keys(p).filter((k) => !PANEL_KEYS.has(k));
      if (unknown.length) fail(`${at}: unknown key ${unknown.map((k) => `"${k}"`).join(', ')}.`);
      if (typeof p.title !== 'string' || !p.title) fail(`${at}: "title" is missing.`);
      const as = p.as as ViewPanel['as'];
      if (!PANEL_RENDERERS.includes(as)) fail(`${at}: "as" must be ${PANEL_RENDERERS.map((r) => `"${r}"`).join(', ')}.`);
      if (as === 'graph' ? p.query !== undefined && typeof p.query !== 'string' : typeof p.query !== 'string') fail(`${at}: "query" must name one query file.`);
      if (p.style !== undefined && !isTextList(p.style)) fail(`${at}: "style" must list style files.`);
      for (const s of (p.style as string[] | undefined) ?? []) if (!looks.has(s)) fail(`${at}: no style file style/${s}.`);
      const texts = (['group', 'hint', 'badge'] as const).filter((k) => p[k] !== undefined);
      for (const k of texts) if (typeof p[k] !== 'string' || !p[k]) fail(`${at}: "${k}" must be a text.`);
      const layout = (p.layout ?? 'force') as ViewPanel['layout'];
      if (!PANEL_LAYOUTS.includes(layout)) fail(`${at}: "layout" must be ${PANEL_LAYOUTS.map((l) => `"${l}"`).join(', ')}.`);
      const labels = (p.labels ?? 'short') as ViewPanel['labels'];
      if (!PANEL_LABELS.includes(labels)) fail(`${at}: "labels" must be ${PANEL_LABELS.map((l) => `"${l}"`).join(', ')}.`);
      if (p.scope !== undefined && (as !== 'graph' || typeof p.scope !== 'string')) fail(`${at}: "scope" (graph panels) must name one query file.`);
      if (p.notes !== undefined && (as === 'rows' || typeof p.notes !== 'string')) fail(`${at}: "notes" (graph and uml panels) must name one query file.`);
      const query = {
        ...(typeof p.query === 'string' ? { query: read(p.query, 'SELECT') } : {}),
        ...(typeof p.scope === 'string' ? { scope: read(p.scope, 'SELECT') } : {}),
        ...(typeof p.notes === 'string' ? { notes: read(p.notes, 'SELECT') } : {}),
      };
      return { title: p.title as string, as, ...query, style: lookOf((p.style as string[] | undefined) ?? []), ...Object.fromEntries(texts.map((k) => [k, p[k]])), layout, labels };
    });
    const columns: ColumnMap = { ...DEFAULT_MAP, ...(map as Partial<ColumnMap>) };
    const preset: GraphPreset = {
      id: name,
      title: view.title as string,
      description: (view.description as string | undefined) ?? '',
      shown: view.hidden !== true,
      show: (view.show as string[] | undefined) ?? [],
      rules,
      ...(view.map ? { map: columns } : {}),
      ...widgets,
      panels,
      hides: [],
      style: look ?? { rules: [], legend: { nodes: {}, edges: {} } },
    };
    return { preset, look, own: { panels: view.panels !== undefined }, isDefault: view.default === true, file };
  });
  const defaults = parsed.filter((p) => p.isDefault);
  if (defaults.length !== 1) failIn('views')(`exactly one base needs "default": true (found ${defaults.length}).`);
  const base = defaults[0]!;
  // Without a draw query the graph would stay empty without a word.
  if (!base.preset.draw) failIn(base.file)(`${base.preset.id}: the default base needs "draw" (the query that draws its graph).`);
  for (const p of parsed) {
    // The map goes with the draw query: a base that draws with the default base's query reads its columns the same way.
    if (!p.preset.draw && !p.preset.map && base.preset.map) p.preset.map = base.preset.map;
    for (const key of Object.keys(WIDGETS) as Array<keyof typeof WIDGETS>) p.preset[key] ??= base.preset[key];
    if (!p.own.panels) p.preset.panels = base.preset.panels;
    p.preset.style = joinStyles([...everyView, ...(p.look ? [p.look] : base.look ? [base.look] : [])]);
  }
  const ids = new Set(parsed.map((p) => p.preset.id));
  const filters = lists.filters.map(({ view, file }): PresetFilter => {
    const { name, fail, read, rules, look } = common(view, file, FILTER_KEYS);
    if (view.requires !== undefined && !isTextList(view.requires)) fail('"requires" must list base ids.');
    const requires = (view.requires as string[] | undefined) ?? [];
    for (const r of requires) if (!ids.has(r)) fail(`"requires": no base "${r}".`);
    if (view.hides !== undefined && typeof view.hides !== 'string') fail('"hides" must name one query file.');
    if ((rules.length > 0) === (view.hides !== undefined)) fail('a filter adds queries ("graph") or hides things ("hides"): one of the two.');
    const hides = view.hides === undefined ? {} : { hides: read(view.hides as string, 'SELECT') };
    return { id: name, title: view.title as string, description: (view.description as string | undefined) ?? '', rules, ...hides, requires, default: view.default === true, style: look ?? { rules: [], legend: { nodes: {}, edges: {} } } };
  });
  // Each base runs the hides queries of the filters that fit it (on or off: switching one runs nothing again).
  for (const { preset } of parsed)
    preset.hides = filters.filter((f) => f.hides !== undefined && (!f.requires.length || f.requires.includes(preset.id))).map((f) => ({ id: f.id, query: f.hides!, default: f.default }));
  return { warnings, base: base.preset, bases: [base.preset, ...parsed.filter((p) => p !== base).map((p) => p.preset)], filters };
}

/**
 * A repository query that no entry names (e.g. a lone presets/nomad-signal.rq) becomes a filter of the default base:
 * the id and title from the file name, the description from a first `# comment` line. A query that is not allowed
 * is skipped, with a warning.
 */
function addLoneQueries(repo: PresetFiles, lists: Record<Kind, Entry[]>): string[] {
  const warnings: string[] = [];
  const all = [...lists.bases, ...lists.filters];
  const named = new Set(all.flatMap(({ view }) => [view.graph, ...Object.keys(WIDGETS).map((k) => view[k]), view.hides, ...panelsOf(view).flatMap((p) => [p.query, p.scope, p.notes])].flat()));
  const base = lists.bases.find(({ view }) => view.default === true)?.view;
  for (const [path, text] of inOrder(repo.queries)) {
    if (named.has(path)) continue;
    const file = `${repo.from ?? ''}${path}`;
    const stem = path.replace(/^.*\//, '').replace(/\.rq$/, '');
    const id = /^[A-Za-z]/.test(stem) ? stem.replace(/[^\w-]/g, '-') : `q-${stem.replace(/[^\w-]/g, '-')}`;
    const problem = checkRule(text);
    if (problem) warnings.push(`${file}: ${problem}`);
    else if (!base || typeof base.id !== 'string') warnings.push(`${file}: no default base to add to.`);
    else if (all.some(({ view }) => view.id === id)) warnings.push(`${file}: not used, "${id}" exists already.`);
    else {
      const description = /^\s*#\s*(.+)/.exec(text)?.[1]?.trim() ?? '';
      lists.filters.push({ view: { id, title: stem.replace(/[-_]+/g, ' '), description, graph: [path], requires: [base.id] }, file });
    }
  }
  return warnings;
}

/**
 * What a selection draws: the base (`?view=`, else the default base) and the filters switched on that fit it
 * (`?with=`; null = the filters marked "default"). With filters that add on, the view adds their queries to the
 * base's (one chain) and their style to its look; the hides filters on are `hiding` (the view stays the same, so
 * nothing runs again). The same selection gives the same object (for caches and memos).
 */
export interface Selection {
  base: GraphPreset;
  view: GraphPreset;
  /** The filters that fit the base, and those switched on. */
  fitting: PresetFilter[];
  on: PresetFilter[];
  /** The ids of the hides filters switched on. */
  hiding: string[];
}

const selections = new WeakMap<PresetSet, Map<string, Selection>>();
const views = new WeakMap<PresetSet, Map<string, GraphPreset>>();
const cacheOf = <T>(caches: WeakMap<PresetSet, Map<string, T>>, set: PresetSet) => caches.get(set) ?? caches.set(set, new Map()).get(set)!;

export function selectView(set: PresetSet, baseId: string | null, withIds: readonly string[] | null): Selection {
  const base = set.bases.find((b) => b.id === baseId) ?? set.base;
  const fitting = set.filters.filter((f) => !f.requires.length || f.requires.includes(base.id));
  const on = fitting.filter((f) => (withIds ? withIds.includes(f.id) : f.default));
  const key = [base.id, ...on.map((f) => f.id)].join('+');
  const cache = cacheOf(selections, set);
  let hit = cache.get(key);
  if (!hit) {
    const adding = on.filter((f) => f.rules.length);
    const viewKey = [base.id, ...adding.map((f) => f.id)].join('+');
    const shared = cacheOf(views, set);
    const view =
      shared.get(viewKey) ??
      (adding.length ? { ...base, id: viewKey, title: [base.title, ...adding.map((f) => f.title)].join(' + '), rules: adding.flatMap((f) => f.rules), base, style: joinStyles([base.style, ...adding.map((f) => f.style)]) } : base);
    shared.set(viewKey, view);
    hit = { base, view, fitting, on, hiding: on.filter((f) => f.hides !== undefined).map((f) => f.id) };
    cache.set(key, hit);
  }
  return hit;
}

/**
 * The bases and filters: views/*.json (the UI map), their queries (base/ and filters/, plain SPARQL) and the look
 * (style/*.css): the app's own (src/api/presets/), with the ontology repository's `repo` first when given. When the
 * repository's files do not fit together (e.g. an entry names a missing or refused query), the app's are used and
 * the warning says why. `notes`: warnings from reading them.
 */
export async function loadPresets(files: PresetFiles = APP_PRESET_FILES, repo: PresetFiles | null = null, notes: string[] = []): Promise<PresetSet> {
  const warnings = [...notes];
  let views: ReturnType<typeof parseViews>;
  try {
    views = parseViews(files, repo);
  } catch (e) {
    if (!repo) throw e;
    warnings.push(`The ontology repository's presets are not used: ${e instanceof Error ? e.message : String(e)}`);
    views = parseViews(files);
  }
  warnings.push(...views.warnings);
  return { base: views.base, bases: views.bases, filters: views.filters, warning: warnings.length ? warnings.join(' · ') : null };
}

/** Largest repository preset file, and most files, the app reads. */
export const MAX_PRESET_FILE = 256 * 1024;
export const MAX_PRESET_FILES = 100;

/** Where a file of the repository's presets/ folder goes: views/*.json, style/*.css, any other .rq (by its path there, e.g. base/owl/labels.rq). */
function placeOf(rel: string): ['views' | 'style' | 'queries', string] | null {
  if (/^views\/[^/]+\.json$/.test(rel)) return ['views', rel.slice('views/'.length)];
  if (/^style\/[^/]+\.css$/.test(rel)) return ['style', rel.slice('style/'.length)];
  if (rel.endsWith('.rq') && !/^(views|style)\//.test(rel)) return ['queries', rel];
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

/**
 * The bases and filters for a loaded ontology: its repository's presets/ (same commit, resolved before the app's
 * files), else the app's own: when the repository has none or they fail (with a warning), and always with
 * unless VITE_USE_DEFAULT_PRESET=false. No source = the app's only.
 */
export async function loadPresetsFor(source: LoadedSource | null, read: ReadMode | null, useDefault = config.presets.useDefault): Promise<PresetSet> {
  if (!source || !read || useDefault) return loadPresets();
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
