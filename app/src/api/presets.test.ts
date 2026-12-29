import { describe, expect, it } from 'vitest';
import { APP_PRESET_FILES, loadPresets as load, parseViews, type PresetFiles } from './presets';
import { bindThis, checkRule } from './rdf/presets';

const Q = 'CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }';
const D = 'SELECT ?h ?r ?t WHERE { ?h ?r ?t }';
const loadPresets = (files: Partial<PresetFiles> = {}) => load({ ...APP_PRESET_FILES, ...files });
/** One views file (views/a.json) and its queries; the default view draws with draw.rq unless it names its own. */
const views = (list: object[], queries: Record<string, string> = { 'a.rq': Q, 'b.rq': Q, 'c.rq': Q }): PresetFiles => ({
  views: { 'a.json': JSON.stringify({ views: list.map((v) => ('default' in v ? { draw: 'draw.rq', ...v } : v)) }) },
  queries: { 'draw.rq': D, ...queries },
  style: {},
});
const one = (doc: object | string) => ({ 'a.json': typeof doc === 'string' ? doc : JSON.stringify(doc) });

describe('loadPresets: the app\'s own files (src/api/presets/), not the ontology repository', () => {
  it('the OWL base and the Taxonomy and NOMAD chips, the OWL look, no warning', async () => {
    const set = await loadPresets();
    expect([set.base.id, ...set.presets.map((p) => p.id)]).toEqual(['owl', 'taxonomy', 'nomad']);
    expect(set.base.show).toEqual(['owl:Class']);
    // Kind names, legend order and the links that point up are the draw query's, not the view file's.
    expect(set.base.draw).toMatch(/\(owl:Class "owl:Class" "Class" 0 UNDEF\)/);
    expect(set.base.draw).toMatch(/\(rdfs:subClassOf "rdfs:subClassOf" "Sub class of" \d+ true\)/);
    expect(set.base.rules).toHaveLength(6); // OWL constructs, kinds, labels
    const nomad = set.presets.find((p) => p.id === 'nomad')!;
    expect(nomad.base?.id).toBe('owl');
    expect(nomad.rules.map((r) => r.match(/CONSTRUCT \{ \?c rep:(\w+)/)?.[1])).toEqual(['HasRepresentation', 'HasSignal']);
    expect(set.presets.find((p) => p.id === 'taxonomy')?.base).toBeUndefined();
    // The OWL look: one style/*.css rule per kind / relation, every one of them kept.
    expect(set.style.legend.nodes['owl:Class']).toEqual({ color: '#FFCC07', shape: 'ellipse' });
    expect(set.style.legend.edges['owl:allValuesFrom']).toEqual({ color: '#FF0066', line: 'dashed' });
    expect([set.base.draw, set.base.labels, set.base.tree, set.base.chips, set.base.details, set.base.relations].every((q) => typeof q === 'string')).toBe(true);
    // A view without its own draw and labels queries uses the default view's.
    expect(nomad.draw).toBe(set.base.draw);
    expect(set.warning).toBeNull();
  });

  it('FAIRmat\'s own terms only in queries/fairmat/ and views/30-fairmat.json: the OWL and Taxonomy views work on any ontology', () => {
    const all = { ...Object.fromEntries(Object.entries(APP_PRESET_FILES.queries).map(([k, v]) => [`queries/${k}`, v])), ...Object.fromEntries(Object.entries(APP_PRESET_FILES.views).map(([k, v]) => [`views/${k}`, v])), ...Object.fromEntries(Object.entries(APP_PRESET_FILES.style).map(([k, v]) => [`style/${k}`, v])) };
    const coupled = Object.keys(all).filter((path) => /fairmat-nfdi\.eu|nomad/i.test(all[path]!));
    expect(coupled.sort()).toEqual(['queries/fairmat/nomad-representation.rq', 'queries/fairmat/nomad-signal.rq', 'views/30-fairmat.json']);
    expect(Object.keys(APP_PRESET_FILES.queries).every((path) => /^(owl|taxonomy|fairmat)\/[\w-]+\.rq$/.test(path))).toBe(true);
  });

  it('every shipped query is a plain SPARQL file with its own PREFIX lines', () => {
    const files = Object.entries(APP_PRESET_FILES.queries);
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const [, text] of files) expect(text).toMatch(/^PREFIX \w+: <[^>]+>/);
  });

  it('style/*.css: kept rules, what was dropped as a warning', async () => {
    const set = await loadPresets({ style: { 'x.css': "node[kind = 'class'] { background-color: #123456; background-image: url(x.png) } @import url(x.css);" } });
    expect(set.style.rules).toEqual([{ selector: "node[kind = 'class']", style: { 'background-color': '#123456' } }]);
    expect(set.warning).toMatch(/^style\/x\.css: .*background-image/);
  });
});

describe('parseViews: views/*.json, the UI map', () => {
  it('a view whose queries start with the default view\'s adds to it; others replace it; hidden = behind "+N"', () => {
    const { base, presets } = parseViews(
      views([
        { id: 'skos', title: 'Concepts', default: true, graph: ['a.rq'] },
        { id: 'hu', title: 'HU view', description: 'D', graph: ['a.rq', 'b.rq'] },
        { id: 'flat', title: 'Flat', hidden: true, graph: ['b.rq', 'a.rq'] },
      ]),
    );
    expect(base).toEqual({ id: 'skos', title: 'Concepts', description: '', shown: true, show: [], rules: [Q], draw: D, facetConfig: { off: [], columns: {} } });
    expect(presets.map((p) => [p.id, p.base?.id, p.rules.length, p.shown, p.description])).toEqual([
      ['hu', 'skos', 1, true, 'D'],
      ['flat', undefined, 2, false, ''],
    ]);
  });

  it('errors name the view and the file', () => {
    const one = (view: object, queries?: Record<string, string>) => () => parseViews(views([{ id: 'base', title: 'B', default: true, graph: ['a.rq'] }, view], queries));
    expect(one({ id: 'x', title: 'X', graph: ['missing.rq'] })).toThrow(/view x: no query file queries\/missing\.rq/);
    expect(one({ id: 'x', title: 'X', graph: ['a.rq'], rules: [] })).toThrow(/view x: unknown key "rules"/);
    expect(one({ id: 'base', title: 'X', graph: ['a.rq'] })).toThrow(/used twice/);
    expect(one({ id: 'x', graph: ['a.rq'] })).toThrow(/"title" is missing/);
    expect(one({ id: 'x', title: 'X', graph: [] })).toThrow(/"graph" must list/);
    expect(one({ id: 'x', title: 'X', graph: ['toString'] })).toThrow(/no query file queries\/toString/); // not an inherited key
    expect(one({ id: 'x', title: 'X', graph: ['s.rq'] }, { 'a.rq': Q, 's.rq': 'CONSTRUCT { ?s ?p ?o } WHERE { SERVICE <http://x> { ?s ?p ?o } }' })).toThrow(/view x: queries\/s\.rq: SERVICE/);
    expect(one({ id: 'x', title: 'X', graph: ['s.rq'] }, { 'a.rq': Q, 's.rq': 'SELECT * WHERE { ?s ?p ?o }' })).toThrow(/only CONSTRUCT/);
  });

  it('widget queries (all SELECT: "draw", "tree", "chips", "details", …): a view without its own uses the default view\'s', () => {
    const S = 'SELECT ?item ?group WHERE { ?item a ?group }';
    const queries = { 'a.rq': Q, 't.rq': S, 'c.rq': S, 'd.rq': 'SELECT ?h ?r ?t WHERE { $this ?r ?t BIND($this AS ?h) }', 'own.rq': S };
    const { base, presets } = parseViews(
      views(
        [
          { id: 'a', title: 'A', default: true, graph: ['a.rq'], tree: 't.rq', chips: 'c.rq', details: 'd.rq' },
          { id: 'b', title: 'B', graph: ['a.rq'], chips: 'own.rq' },
        ],
        queries,
      ),
    );
    expect([base.tree, base.chips, base.details]).toEqual([S, S, queries['d.rq']]);
    expect([presets[0]!.tree, presets[0]!.chips, presets[0]!.details]).toEqual([S, S, queries['d.rq']]);
    const one = (view: object) => () => parseViews(views([{ id: 'a', title: 'A', default: true, graph: ['a.rq'], ...view }], queries));
    expect(one({ tree: 'a.rq' })).toThrow(/view a: queries\/a\.rq: only SELECT/);
    expect(one({ details: 'a.rq' })).toThrow(/view a: queries\/a\.rq: only SELECT/);
    expect(one({ chips: ['c.rq'] })).toThrow(/"chips" must name one query file/);
    expect(one({ tree: 'none.rq' })).toThrow(/no query file queries\/none\.rq/);
  });

  it('"facets", "facetsOff", "facetColumns": inherited from the default view unless a view has its own; data only, checked', () => {
    const S = 'SELECT ?item ?group ?label WHERE { ?item a ?group BIND("x" AS ?label) }';
    const queries = { 'a.rq': Q, 'f.rq': S };
    const columns = { lang: { title: 'Language', varies: ['label'], default: 'en' } };
    const { base, presets } = parseViews(
      views(
        [
          { id: 'a', title: 'A', default: true, graph: ['a.rq'], facets: 'f.rq', facetsOff: ['Deprecated'], facetColumns: columns },
          { id: 'b', title: 'B', graph: ['a.rq'] },
          { id: 'c', title: 'C', graph: ['a.rq'], facetsOff: [] },
        ],
        queries,
      ),
    );
    expect(base).toMatchObject({ facets: S, facetConfig: { off: ['Deprecated'], columns } });
    expect(presets[0]).toMatchObject({ facets: S, facetConfig: { off: ['Deprecated'], columns } });
    expect(presets[1]!.facetConfig).toEqual({ off: [], columns });
    const one = (view: object) => () => parseViews(views([{ id: 'a', title: 'A', default: true, graph: ['a.rq'], ...view }], queries));
    expect(one({ facets: 'a.rq' })).toThrow(/view a: queries\/a\.rq: only SELECT/);
    expect(one({ facetsOff: 'Deprecated' })).toThrow(/view a: "facetsOff" must list chip labels/);
    expect(one({ facetColumns: { lang: 'Language' } })).toThrow(/view a: "facetColumns" maps a row column/);
    expect(one({ facetColumns: { 'la ng': { title: 'L' } } })).toThrow(/"facetColumns"/);
    expect(one({ facetColumns: { lang: { title: 'L', varies: [], pick: 'de' } } })).toThrow(/"facetColumns"/);
    expect(one({ facetColumns: { lang: { title: 'L' } } })).toThrow(/"facetColumns"/);
    expect(one({ deprecated: 'f.rq' })).toThrow(/unknown key "deprecated"/);
  });

  it('"show" (kinds the legend starts with); no "names" or "hierarchy": the draw query says those', () => {
    const list = [{ id: 'a', title: 'A', default: true, graph: ['a.rq'], show: ['skos:Concept'] }];
    expect(parseViews(views(list)).base.show).toEqual(['skos:Concept']);
    expect(() => parseViews(views([{ ...list[0], show: 'skos:Concept' }]))).toThrow(/view a: "show" must list/);
    expect(() => parseViews({ ...views(list), views: one({ views: list, names: { 'skos:Concept': 'Concept' } }) })).toThrow(/expected \{ "views": \[ … \] \}/);
    expect(() => parseViews({ ...views(list), views: one({ views: list, hierarchy: ['skos:broader'] }) })).toThrow(/expected \{ "views"/);
  });

  it('views/*.json combine in file-name order: a later view with the same id replaces', () => {
    const files: PresetFiles = {
      views: {
        '20-mine.json': JSON.stringify({ views: [{ id: 'b', title: 'Mine', graph: ['b.rq'] }, { id: 'c', title: 'C', graph: ['a.rq'] }] }),
        '10-base.json': JSON.stringify({ views: [{ id: 'a', title: 'A', default: true, graph: ['a.rq'], draw: 'd.rq' }, { id: 'b', title: 'Old', graph: ['a.rq'] }] }),
      },
      queries: { 'a.rq': Q, 'b.rq': Q, 'd.rq': D },
      style: {},
    };
    const { base, presets } = parseViews(files);
    expect([base.id, ...presets.map((p) => `${p.id}:${p.title}`)]).toEqual(['a', 'b:Mine', 'c:C']);
    expect(() => parseViews({ ...files, views: { ...files.views, '30-bad.json': '{' } })).toThrow(/^views\/30-bad\.json: /);
  });

  it('style/*.css join in file-name order: a later rule wins, as in CSS', async () => {
    const set = await loadPresets({ style: { 'b.css': "node[kind = 'x:A'] { background-color: #222222 }", 'a.css': "node[kind = 'x:A'] { background-color: #111111; shape: diamond }" } });
    expect(set.style.rules.map((r) => r.style['background-color'])).toEqual(['#111111', '#222222']);
    expect(set.style.legend.nodes['x:A']).toEqual({ color: '#222222', shape: 'diamond' });
  });

  it('exactly one default view; the file must be a views list', () => {
    expect(() => parseViews(views([{ id: 'a', title: 'A', graph: ['a.rq'] }]))).toThrow(/exactly one view .* \(found 0\)/);
    expect(() => parseViews({ ...views([]), views: one('{"views": [], "extra": 1}') })).toThrow(/expected \{ "views"/);
    expect(() => parseViews({ ...views([]), views: one('{') })).toThrow(/^views\/a\.json: /);
    // A default view without a draw query would draw nothing without a word (an institute's views file).
    expect(() => parseViews({ ...views([]), views: one({ views: [{ id: 'a', title: 'A', default: true, graph: ['a.rq'] }] }) })).toThrow(/^views\/a\.json: view a: the default view needs "draw"/);
  });
});

describe('checkRule: limits for every rule', () => {
  it('binds $this only to an IRI (no query injection)', () => {
    expect(bindThis('CONSTRUCT { $this ?p ?o } WHERE { ?this ?p ?o }', 'https://x.org/a')).toBe('CONSTRUCT { <https://x.org/a> ?p ?o } WHERE { <https://x.org/a> ?p ?o }');
    expect(() => bindThis('ASK { $this ?p ?o }', 'https://x.org/a> } . ?s ?p ?o . { <x')).toThrow(/Not an IRI/);
    expect(() => bindThis('ASK { $this ?p ?o }', '_:b0')).toThrow(/Not an IRI/);
  });
  it('CONSTRUCT runs', () => {
    expect(checkRule('PREFIX x: <http://x/#a> CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }')).toBeNull();
  });
  it('SERVICE is refused anywhere, also in a comment or string (it cannot be hidden)', () => {
    expect(checkRule('CONSTRUCT { ?s ?p ?o } WHERE { SERVICE <http://evil/sparql> { ?s ?p ?o } }')).toMatch(/SERVICE/);
    expect(checkRule("CONSTRUCT { ?s ?p ?o } WHERE { # it's\n service <http://x> { ?s ?p ?o } }")).toMatch(/SERVICE/);
  });
  it('other query kinds are refused', () => {
    expect(checkRule('SELECT * WHERE { ?s ?p ?o }')).toMatch(/only CONSTRUCT/);
    expect(checkRule('# CONSTRUCT\nSELECT * WHERE { ?s ?p ?o }', 'SELECT')).toBeNull();
    expect(checkRule('CONSTRUCT { ?s ?p ?o } WHERE { { SELECT ?s WHERE { ?s ?p ?o } } }', 'SELECT')).toMatch(/only SELECT/);
    expect(checkRule('SELECT * WHERE { SERVICE <http://x> { ?s ?p ?o } }', 'SELECT')).toMatch(/SERVICE/);
  });
});
