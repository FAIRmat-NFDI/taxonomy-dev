import { describe, expect, it } from 'vitest';
import { APP_PRESET_FILES, loadPresets as load, parseViews, selectView, type PresetFiles } from './presets';
import { bindThis, checkRule } from './rdf/presets';

const Q = 'CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }';
const D = 'SELECT ?h ?r ?t WHERE { ?h ?r ?t }';
const loadPresets = (files: Partial<PresetFiles> = {}) => load({ ...APP_PRESET_FILES, ...files });
/** One views file (views/a.json): its bases and filters, and their queries; the default base draws with draw.rq unless it names its own. */
const views = (list: object[], queries: Record<string, string> = { 'a.rq': Q, 'b.rq': Q, 'c.rq': Q }, filters: object[] = [], style: Record<string, string> = {}): PresetFiles => ({
  views: { 'a.json': JSON.stringify({ bases: list.map((v) => ('default' in v ? { draw: 'draw.rq', ...v } : v)), filters }) },
  queries: { 'draw.rq': D, ...queries },
  style,
});
const one = (doc: object | string) => ({ 'a.json': typeof doc === 'string' ? doc : JSON.stringify(doc) });
const NONE = { rules: [], legend: { nodes: {}, edges: {} } };

describe('loadPresets: the app\'s own files (src/api/presets/), not the ontology repository', () => {
  it('the OWL, Taxonomy and RDF bases, the Hide deprecated filter and the HasRepresentation and HasSignal filters of OWL, the OWL look, no warning', async () => {
    const set = await loadPresets();
    expect(set.bases.map((p) => p.id)).toEqual(['owl', 'taxonomy', 'rdf']);
    expect(set.base.id).toBe('owl');
    expect(set.base.show).toEqual(['owl:Class']);
    // Kind names, legend order and the links that point up are the draw query's, not the view file's.
    expect(set.base.draw).toMatch(/\(owl:Class "owl:Class" "Class" 0 UNDEF\)/);
    expect(set.base.draw).toMatch(/\(rdfs:subClassOf "rdfs:subClassOf" "Sub class of" \d+ true\)/);
    expect(set.base.rules).toHaveLength(6); // OWL constructs, kinds, labels
    expect(set.filters.map((f) => [f.id, f.requires, f.default, f.rules.map((r) => r.match(/CONSTRUCT \{ \?c rep:(\w+)/)?.[1])])).toEqual([
      ['no-deprecated', [], true, []],
      ['representation', ['owl'], false, ['HasRepresentation']],
      ['signal', ['owl'], false, ['HasSignal']],
      ['only-signal', ['owl'], false, []],
    ]);
    // The OWL look: style/owl.css, named by the OWL base; Taxonomy, without its own, uses it too.
    expect(set.base.style.legend.nodes['owl:Class']).toEqual({ color: '#FFCC07', shape: 'ellipse' });
    expect(set.base.style.legend.edges['owl:allValuesFrom']).toEqual({ color: '#FF0066', line: 'dashed' });
    expect(set.bases[1]!.style).toEqual(set.base.style);
    expect([set.base.draw, set.base.details, ...set.base.panels.map((p) => p.query ?? '')].every((q) => typeof q === 'string')).toBe(true);
    // Taxonomy draws its own output (the class hierarchy): its tree and chips are its draw rows.
    expect(set.bases[1]!.draw).toMatch(/Taxonomy base's output/);
    // The RDF base: no rules, every triple (its own draw query).
    expect([set.bases[2]!.rules, set.bases[2]!.draw]).toEqual([[], expect.stringMatching(/\?h \?r \?t FILTER\(!isLiteral\(\?t\)\)/)]);
    expect(set.warning).toBeNull();
  });

  it('FAIRmat\'s own terms only in filters/fairmat/ and views/30-fairmat.json: the OWL and Taxonomy bases work on any ontology', () => {
    const all = { ...APP_PRESET_FILES.queries, ...Object.fromEntries(Object.entries(APP_PRESET_FILES.views).map(([k, v]) => [`views/${k}`, v])), ...Object.fromEntries(Object.entries(APP_PRESET_FILES.style).map(([k, v]) => [`style/${k}`, v])) };
    const coupled = Object.keys(all).filter((path) => /fairmat-nfdi\.eu|nomad/i.test(all[path]!));
    expect(coupled.sort()).toEqual(['filters/fairmat/nomad-only-signal.rq', 'filters/fairmat/nomad-representation.rq', 'filters/fairmat/nomad-signal.rq', 'views/30-fairmat.json']);
    expect(Object.keys(APP_PRESET_FILES.queries).every((path) => /^(base|filters)\/[\w-]+\/[\w-]+\.rq$/.test(path))).toBe(true);
  });

  it('every shipped query is a plain SPARQL file with its own PREFIX lines', () => {
    const files = Object.entries(APP_PRESET_FILES.queries);
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const [, text] of files) expect(text).toMatch(/^PREFIX \w+: <[^>]+>/);
  });

  it('style/*.css: kept rules, what was dropped as a warning; a file no entry names is every view\'s look', async () => {
    const set = await loadPresets({ style: { 'owl.css': APP_PRESET_FILES.style['owl.css']!, 'uml.css': APP_PRESET_FILES.style['uml.css']!, 'graphol.css': APP_PRESET_FILES.style['graphol.css']!, 'x.css': "node[kind = 'class'] { background-color: #123456; background-image: url(x.png) } @import url(x.css);" } });
    for (const b of set.bases) expect(b.style.rules[0]).toEqual({ selector: "node[kind = 'class']", style: { 'background-color': '#123456' } });
    expect(set.warning).toMatch(/^style\/x\.css: .*background-image/);
  });
});

describe('parseViews: views/*.json, the bases and the filters', () => {
  it('bases are whole views, one at a time; hidden = listed last', () => {
    const { base, bases } = parseViews(
      views([
        { id: 'skos', title: 'Concepts', default: true, graph: ['a.rq'] },
        { id: 'hu', title: 'HU view', description: 'D', graph: ['a.rq', 'b.rq'] },
        { id: 'flat', title: 'Flat', hidden: true, graph: ['b.rq', 'a.rq'] },
      ]),
    );
    expect(base).toEqual({ id: 'skos', title: 'Concepts', description: '', shown: true, show: [], rules: [Q], draw: D, panels: [], hides: [], style: NONE });
    expect(bases.map((p) => [p.id, p.base, p.rules.length, p.shown, p.description])).toEqual([
      ['skos', undefined, 1, true, ''],
      ['hu', undefined, 2, true, 'D'],
      ['flat', undefined, 2, false, ''],
    ]);
  });

  it('filters add to the bases they require; a selection is the base\'s queries, then the filters\' (same object each time)', () => {
    const style = { 'r.css': "edge[relation = 'x:R'] { line-color: #ff0000 }", 'own.css': "node[kind = 'x:A'] { shape: diamond }" };
    const set = {
      ...parseViews(
        views(
          [
            { id: 'owl', title: 'OWL', default: true, graph: ['a.rq'], style: ['own.css'] },
            { id: 'tax', title: 'Tax', graph: ['b.rq'] },
          ],
          { 'a.rq': Q, 'b.rq': Q, 'r.rq': 'CONSTRUCT { ?s <x:R> ?o } WHERE { ?s ?p ?o }', 's.rq': Q },
          [
            { id: 'rep', title: 'Rep', graph: ['r.rq'], requires: ['owl'], style: ['r.css'] },
            { id: 'any', title: 'Any', graph: ['s.rq'], default: true },
          ],
          style,
        ),
      ),
      warning: null,
    };
    // No ?with=: the default filters.
    const first = selectView(set, null, null);
    expect([first.base.id, first.on.map((f) => f.id), first.fitting.map((f) => f.id), first.view.title]).toEqual(['owl', ['any'], ['rep', 'any'], 'OWL + Any']);
    const both = selectView(set, 'owl', ['rep', 'any']);
    expect([both.view.id, both.view.base?.id, both.view.rules.length]).toEqual(['owl+rep+any', 'owl', 2]);
    expect(both.view.style.rules.map((r) => r.selector)).toEqual(["node[kind = 'x:A']", "edge[relation = 'x:R']"]);
    expect(selectView(set, 'owl', ['rep', 'any'])).toBe(both);
    // Another base: a filter it does not take is off; none on = the base itself.
    const tax = selectView(set, 'tax', ['rep']);
    expect([tax.on, tax.fitting.map((f) => f.id), tax.view]).toEqual([[], ['any'], tax.base]);
    expect(tax.base.style.rules.map((r) => r.selector)).toEqual(["node[kind = 'x:A']"]); // the default base's
    expect(selectView(set, 'nope', []).view).toBe(set.base);
    const bad = (filter: object) => () => parseViews(views([{ id: 'owl', title: 'OWL', default: true, graph: ['a.rq'] }], undefined, [filter]));
    expect(bad({ id: 'f', title: 'F', graph: ['a.rq'], requires: ['nope'] })).toThrow(/f: "requires": no base "nope"/);
    expect(bad({ id: 'f', title: 'F', graph: ['a.rq'], draw: 'draw.rq' })).toThrow(/f: unknown key "draw"/);
    expect(bad({ id: 'f', title: 'F', graph: ['a.rq'], style: ['none.css'] })).toThrow(/f: no style file style\/none\.css/);
  });

  it('errors name the entry and the file', () => {
    const one = (view: object, queries?: Record<string, string>) => () => parseViews(views([{ id: 'base', title: 'B', default: true, graph: ['a.rq'] }, view], queries));
    expect(one({ id: 'x', title: 'X', graph: ['missing.rq'] })).toThrow(/x: no query file missing\.rq/);
    expect(one({ id: 'x', title: 'X', graph: ['a.rq'], rules: [] })).toThrow(/x: unknown key "rules"/);
    expect(one({ id: 'base', title: 'X', graph: ['a.rq'] })).toThrow(/used twice/);
    expect(one({ id: 'x', graph: ['a.rq'] })).toThrow(/"title" is missing/);
    expect(one({ id: 'x', title: 'X', graph: 'a.rq' })).toThrow(/"graph" must list/);
    expect(one({ id: 'x', title: 'X', graph: ['toString'] })).toThrow(/no query file toString/); // not an inherited key
    expect(one({ id: 'x', title: 'X', graph: ['s.rq'] }, { 'a.rq': Q, 's.rq': 'CONSTRUCT { ?s ?p ?o } WHERE { SERVICE <http://x> { ?s ?p ?o } }' })).toThrow(/x: s\.rq: SERVICE/);
    expect(one({ id: 'x', title: 'X', graph: ['s.rq'] }, { 'a.rq': Q, 's.rq': 'SELECT * WHERE { ?s ?p ?o }' })).toThrow(/only CONSTRUCT/);
  });

  it('widget queries (all SELECT: "draw", "details", …): a base without its own uses the default base\'s; the tree, chips and names are the draw rows', () => {
    const S = 'SELECT ?item ?group WHERE { ?item a ?group }';
    const queries = { 'a.rq': Q, 't.rq': S, 'c.rq': S, 'd.rq': 'SELECT ?h ?r ?t WHERE { $this ?r ?t BIND($this AS ?h) }', 'own.rq': S };
    const { base, bases } = parseViews(
      views(
        [
          { id: 'a', title: 'A', default: true, graph: ['a.rq'], draw: 't.rq', details: 'd.rq' },
          { id: 'b', title: 'B', graph: ['a.rq'], draw: 'own.rq' },
        ],
        queries,
      ),
    );
    expect([base.draw, base.details]).toEqual([S, queries['d.rq']]);
    expect([bases[1]!.draw, bases[1]!.details]).toEqual([S, queries['d.rq']]);
    const one = (view: object) => () => parseViews(views([{ id: 'a', title: 'A', default: true, graph: ['a.rq'], ...view }], queries));
    expect(one({ draw: 'a.rq' })).toThrow(/a: a\.rq: only SELECT/);
    expect(one({ details: 'a.rq' })).toThrow(/a: a\.rq: only SELECT/);
    expect(one({ details: ['c.rq'] })).toThrow(/"details" must name one query file/);
    expect(one({ draw: 'none.rq' })).toThrow(/no query file none\.rq/);
    // Old views files: the widgets these named are the draw rows now (the ?group column).
    expect(one({ tree: 't.rq', chips: 'c.rq' })).toThrow(/a: "tree", "chips": the tree, the chips and the names come from the base's draw rows now/);
    expect(one({ labels: 't.rq' })).toThrow(/"labels": .*remove it/);
  });

  it('"panels": the node page sections in order, each a renderer with its query (none for "graph") and style; inherited', () => {
    const R = 'SELECT ?h ?r ?t WHERE { $this ?r ?t BIND($this AS ?h) }';
    const queries = { 'a.rq': Q, 'r.rq': R };
    const style = { 'uml.css': 'node { background-color: #FFF8D6; }', 'owl.css': 'edge { width: 2; }' };
    const panels = [{ title: 'Relations', as: 'rows', query: 'r.rq' }, { title: 'UML', as: 'uml', query: 'r.rq', style: ['uml.css'] }, { title: 'Graph', as: 'graph' }];
    const { base, bases } = parseViews(
      views(
        [
          { id: 'a', title: 'A', default: true, graph: ['a.rq'], panels },
          { id: 'b', title: 'B', graph: ['a.rq'] },
          { id: 'c', title: 'C', graph: ['a.rq'], panels: [] },
        ],
        queries,
        [],
        style,
      ),
    );
    expect(base.panels.map((p) => [p.title, p.as, p.query, p.style.rules.length])).toEqual([['Relations', 'rows', R, 0], ['UML', 'uml', R, 1], ['Graph', 'graph', undefined, 0]]);
    expect(bases[1]!.panels).toBe(base.panels);
    expect(bases[2]!.panels).toEqual([]);
    // A style file a panel names is that panel's look only: not every view's.
    expect(base.style.rules.map((r) => r.selector)).toEqual(['edge']);
    const one = (p: object) => () => parseViews(views([{ id: 'a', title: 'A', default: true, graph: ['a.rq'], panels: [p] }], queries, [], style));
    expect(one({ title: 'X', as: 'table', query: 'r.rq' })).toThrow(/a: panel 1: "as" must be "rows", "graph", "uml"/);
    expect(one({ title: 'X', as: 'graph', query: ['r.rq'] })).toThrow(/"query" must name one query file/);
    expect(one({ title: 'X', as: 'graph', query: 'a.rq' })).toThrow(/a: a\.rq: only SELECT/);
    expect(parseViews(views([{ id: 'a', title: 'A', default: true, graph: ['a.rq'], panels: [{ title: 'G', as: 'graph', query: 'r.rq', style: ['uml.css'] }] }], queries, [], style)).base.panels[0]).toMatchObject({ as: 'graph', query: R });
    expect(one({ title: 'X', as: 'rows' })).toThrow(/"query" must name one query file/);
    expect(one({ title: 'X', as: 'rows', query: 'a.rq' })).toThrow(/a: a\.rq: only SELECT/);
    expect(one({ as: 'rows', query: 'r.rq' })).toThrow(/panel 1: "title" is missing/);
    expect(one({ title: 'X', as: 'uml', query: 'r.rq', style: ['none.css'] })).toThrow(/no style file style\/none\.css/);
    expect(one({ title: 'X', as: 'rows', query: 'r.rq', look: 1 })).toThrow(/unknown key "look"/);
    // group, hint, badge, layout (default force)
    expect(base.panels[0]).toMatchObject({ layout: 'force' });
    expect(base.panels[0]).not.toHaveProperty('group');
    const grouped = parseViews(views([{ id: 'a', title: 'A', default: true, graph: ['a.rq'], panels: [{ title: 'U', as: 'uml', query: 'r.rq', group: 'Axioms', hint: 'Box = class.', badge: 'experimental', layout: 'tree' }] }], queries, [], style));
    expect(grouped.base.panels[0]).toMatchObject({ group: 'Axioms', hint: 'Box = class.', badge: 'experimental', layout: 'tree' });
    expect(one({ title: 'X', as: 'uml', query: 'r.rq', layout: 'circle' })).toThrow(/panel 1: "layout" must be "force", "tree"/);
    // labels: short (default) or whole
    expect(base.panels[0]).toMatchObject({ labels: 'short' });
    expect(one({ title: 'X', as: 'graph', labels: 'long' })).toThrow(/panel 1: "labels" must be "short", "whole"/);
    expect(one({ title: 'X', as: 'uml', query: 'r.rq', group: '' })).toThrow(/panel 1: "group" must be a text/);
    expect(one({ title: 'X', as: 'uml', query: 'r.rq', hint: 3 })).toThrow(/panel 1: "hint" must be a text/);
    // scope: a graph panel's things to draw (a SELECT with $this)
    expect(parseViews(views([{ id: 'a', title: 'A', default: true, graph: ['a.rq'], panels: [{ title: 'G', as: 'graph', query: 'r.rq', scope: 'r.rq' }] }], queries, [], style)).base.panels[0]).toMatchObject({ scope: R });
    expect(one({ title: 'X', as: 'uml', query: 'r.rq', scope: 'r.rq' })).toThrow(/panel 1: "scope" \(graph panels\) must name one query file/);
    expect(one({ title: 'X', as: 'graph', scope: 'a.rq' })).toThrow(/a: a\.rq: only SELECT/);
    // notes: rows under a drawn panel
    expect(parseViews(views([{ id: 'a', title: 'A', default: true, graph: ['a.rq'], panels: [{ title: 'U', as: 'uml', query: 'r.rq', notes: 'r.rq' }] }], queries, [], style)).base.panels[0]).toMatchObject({ notes: R });
    expect(one({ title: 'X', as: 'rows', query: 'r.rq', notes: 'r.rq' })).toThrow(/panel 1: "notes" \(graph and uml panels\)/);
  });

  it('a filter adds queries ("graph") or hides things ("hides": a SELECT ?item); a hides filter switched on changes no query', () => {
    const S = 'SELECT ?item ?group ?label WHERE { ?item a ?group BIND("x" AS ?label) }';
    const queries = { 'a.rq': Q, 'b.rq': Q, 'f.rq': S };
    const filters = [
      { id: 'adds', title: 'Adds', graph: ['b.rq'] },
      { id: 'old', title: 'Hide old', hides: 'f.rq', default: true },
      { id: 'onlyA', title: 'Only A', hides: 'f.rq', requires: ['a'] },
    ];
    const set = { ...parseViews(views([{ id: 'a', title: 'A', default: true, graph: ['a.rq'] }, { id: 'raw', title: 'Raw', graph: [] }], queries, filters)), warning: null };
    expect(set.filters.map((f) => [f.id, f.rules.length, f.hides])).toEqual([['adds', 1, undefined], ['old', 0, S], ['onlyA', 0, S]]);
    // Each base runs the hides queries of the filters that fit it; a base may have no queries of its own.
    expect(set.bases.map((b) => [b.id, b.rules.length, b.hides.map((h) => [h.id, h.default])])).toEqual([['a', 1, [['old', true], ['onlyA', false]]], ['raw', 0, [['old', true]]]]);
    const atFirst = selectView(set, null, null);
    expect([atFirst.view, atFirst.hiding]).toEqual([set.base, ['old']]);
    // Switching a hides filter keeps the view (nothing runs again); one that adds makes a new one.
    expect(selectView(set, null, ['onlyA']).view).toBe(set.base);
    expect(selectView(set, null, ['onlyA']).hiding).toEqual(['onlyA']);
    expect(selectView(set, null, ['adds', 'old']).view.title).toBe('A + Adds');
    expect(selectView(set, null, ['adds']).view).toBe(selectView(set, null, ['adds', 'old']).view);
    const one = (filter: object, base: object = {}) => () => parseViews(views([{ id: 'a', title: 'A', default: true, graph: ['a.rq'], ...base }], queries, [filter]));
    expect(one({ id: 'x', title: 'X' })).toThrow(/x: a filter adds queries \("graph"\) or hides things \("hides"\): one of the two/);
    expect(one({ id: 'x', title: 'X', graph: ['b.rq'], hides: 'f.rq' })).toThrow(/one of the two/);
    expect(one({ id: 'x', title: 'X', hides: 'a.rq' })).toThrow(/x: a\.rq: only SELECT/);
    expect(one({ id: 'x', title: 'X', hides: ['f.rq'] })).toThrow(/"hides" must name one query file/);
    // The facet keys are gone.
    for (const key of ['facets', 'facetsOff', 'facetColumns']) expect(one({ id: 'x', title: 'X', graph: ['b.rq'] }, { [key]: 'f.rq' })).toThrow(new RegExp(`unknown key "${key}"`));
  });

  it('"show" (kinds the legend starts with); no "names" or "hierarchy": the draw query says those', () => {
    const list = [{ id: 'a', title: 'A', default: true, graph: ['a.rq'], show: ['skos:Concept'], draw: 'draw.rq' }];
    expect(parseViews(views(list)).base.show).toEqual(['skos:Concept']);
    expect(() => parseViews(views([{ ...list[0], show: 'skos:Concept' }]))).toThrow(/a: "show" must list/);
    expect(() => parseViews({ ...views(list), views: one({ bases: list, names: { 'skos:Concept': 'Concept' } }) })).toThrow(/expected \{ "bases": \[ … \], "filters": \[ … \] \}/);
    expect(() => parseViews({ ...views(list), views: one({ views: list }) })).toThrow(/expected \{ "bases"/);
  });

  it('views/*.json combine in file-name order: a later entry with the same id replaces', () => {
    const files: PresetFiles = {
      views: {
        '20-mine.json': JSON.stringify({ bases: [{ id: 'b', title: 'Mine', graph: ['b.rq'] }, { id: 'c', title: 'C', graph: ['a.rq'] }] }),
        '10-base.json': JSON.stringify({ bases: [{ id: 'a', title: 'A', default: true, graph: ['a.rq'], draw: 'd.rq' }, { id: 'b', title: 'Old', graph: ['a.rq'] }] }),
      },
      queries: { 'a.rq': Q, 'b.rq': Q, 'd.rq': D },
      style: {},
    };
    const { bases } = parseViews(files);
    expect(bases.map((p) => `${p.id}:${p.title}`)).toEqual(['a:A', 'b:Mine', 'c:C']);
    expect(() => parseViews({ ...files, views: { ...files.views, '30-bad.json': '{' } })).toThrow(/^views\/30-bad\.json: /);
  });

  it('style/*.css join in file-name order: a later rule wins, as in CSS', () => {
    const style = { 'b.css': "node[kind = 'x:A'] { background-color: #222222 }", 'a.css': "node[kind = 'x:A'] { background-color: #111111; shape: diamond }" };
    const { base } = parseViews(views([{ id: 'a', title: 'A', default: true, graph: ['a.rq'] }], undefined, [], style));
    expect(base.style.rules.map((r) => r.style['background-color'])).toEqual(['#111111', '#222222']);
    expect(base.style.legend.nodes['x:A']).toEqual({ color: '#222222', shape: 'diamond' });
  });

  it('exactly one default base; the file must be a list of bases and filters', () => {
    expect(() => parseViews(views([{ id: 'a', title: 'A', graph: ['a.rq'] }]))).toThrow(/exactly one base .* \(found 0\)/);
    expect(() => parseViews({ ...views([]), views: one('{"bases": [], "extra": 1}') })).toThrow(/expected \{ "bases"/);
    expect(() => parseViews({ ...views([]), views: one('{') })).toThrow(/^views\/a\.json: /);
    // A default base without a draw query would draw nothing without a word (an institute's views file).
    expect(() => parseViews({ ...views([]), views: one({ bases: [{ id: 'a', title: 'A', default: true, graph: ['a.rq'] }] }) })).toThrow(/^views\/a\.json: a: the default base needs "draw"/);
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
