import { describe, expect, it } from 'vitest';
import { APP_PRESET_FILES, loadPresets as load, parseViews, type PresetFiles } from './presets';
import { bindThis, checkRule } from './rdf/presets';

const Q = 'CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }';
const loadPresets = (files: Partial<PresetFiles> = {}) => load({ ...APP_PRESET_FILES, ...files });
/** A views.json text and its queries. */
const views = (list: object[], queries: Record<string, string> = { 'a.rq': Q, 'b.rq': Q, 'c.rq': Q }): PresetFiles => ({
  views: JSON.stringify({ views: list }),
  queries,
  style: '',
});

describe('loadPresets: the app\'s own files (src/api/presets/), not the ontology repository', () => {
  it('the OWL base and the Taxonomy and NOMAD chips, the OWL look, no warning', async () => {
    const set = await loadPresets();
    expect([set.base.id, ...set.presets.map((p) => p.id)]).toEqual(['owl', 'taxonomy', 'nomad']);
    expect([set.base.show, set.hierarchy, set.names['owl:Class']]).toEqual([['owl:Class'], ['rdfs:subClassOf', 'rdfs:subPropertyOf'], 'Class']);
    expect(set.base.rules).toHaveLength(6); // OWL constructs, kinds, labels
    const nomad = set.presets.find((p) => p.id === 'nomad')!;
    expect(nomad.base?.id).toBe('owl');
    expect(nomad.rules.map((r) => r.match(/CONSTRUCT \{ \?c rep:(\w+)/)?.[1])).toEqual(['HasRepresentation', 'HasSignal']);
    expect(set.presets.find((p) => p.id === 'taxonomy')?.base).toBeUndefined();
    // The OWL look: one style.css rule per kind / relation, every one of them kept.
    expect(set.style.legend.nodes['owl:Class']).toEqual({ color: '#FFCC07', shape: 'ellipse' });
    expect(set.style.legend.edges['owl:allValuesFrom']).toEqual({ color: '#FF0066', line: 'dashed' });
    expect([set.base.tree, set.base.chips, set.base.details, set.base.relations].every((q) => typeof q === 'string')).toBe(true);
    expect(set.warning).toBeNull();
  });

  it('every shipped query is a plain SPARQL file with its own PREFIX lines', () => {
    const files = Object.entries(APP_PRESET_FILES.queries);
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const [, text] of files) expect(text).toMatch(/^PREFIX \w+: <[^>]+>/);
  });

  it('style.css: kept rules, what was dropped as a warning', async () => {
    const set = await loadPresets({ style: "node[kind = 'class'] { background-color: #123456; background-image: url(x.png) } @import url(x.css);" });
    expect(set.style.rules).toEqual([{ selector: "node[kind = 'class']", style: { 'background-color': '#123456' } }]);
    expect(set.warning).toMatch(/^style\.css: .*background-image/);
  });
});

describe('parseViews: views.json, the UI map', () => {
  it('a view whose queries start with the default view\'s adds to it; others replace it; hidden = behind "+N"', () => {
    const { base, presets } = parseViews(
      views([
        { id: 'skos', title: 'Concepts', default: true, graph: ['a.rq'] },
        { id: 'hu', title: 'HU view', description: 'D', graph: ['a.rq', 'b.rq'] },
        { id: 'flat', title: 'Flat', hidden: true, graph: ['b.rq', 'a.rq'] },
      ]),
    );
    expect(base).toEqual({ id: 'skos', title: 'Concepts', description: '', shown: true, show: [], rules: [Q] });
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

  it('widget queries ("tree", "chips": SELECT; "details": CONSTRUCT): a view without its own uses the default view\'s', () => {
    const S = 'SELECT ?item ?group WHERE { ?item a ?group }';
    const queries = { 'a.rq': Q, 't.rq': S, 'c.rq': S, 'd.rq': 'CONSTRUCT { $this ?p ?o } WHERE { $this ?p ?o }', 'own.rq': S };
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
    expect(one({ details: 't.rq' })).toThrow(/view a: queries\/t\.rq: only CONSTRUCT/);
    expect(one({ chips: ['c.rq'] })).toThrow(/"chips" must name one query file/);
    expect(one({ tree: 'none.rq' })).toThrow(/no query file queries\/none\.rq/);
  });

  it('"show" (kinds the legend starts with) and "hierarchy" (links that point up)', () => {
    const list = [{ id: 'a', title: 'A', default: true, graph: ['a.rq'], show: ['skos:Concept'] }];
    const parsed = parseViews({ ...views(list), views: JSON.stringify({ views: list, hierarchy: ['skos:broader'] }) });
    expect([parsed.base.show, parsed.hierarchy]).toEqual([['skos:Concept'], ['skos:broader']]);
    expect(() => parseViews(views([{ ...list[0], show: 'skos:Concept' }]))).toThrow(/view a: "show" must list/);
    expect(() => parseViews({ ...views(list), views: JSON.stringify({ views: list, hierarchy: 'x' }) })).toThrow(/"hierarchy" must list/);
  });

  it('"names": legend names by CURIE or IRI', () => {
    const list = [{ id: 'a', title: 'A', default: true, graph: ['a.rq'] }];
    expect(parseViews({ ...views(list), views: JSON.stringify({ views: list, names: { 'skos:Concept': 'Concept' } }) }).names).toEqual({ 'skos:Concept': 'Concept' });
    expect(parseViews(views(list)).names).toEqual({});
    expect(() => parseViews({ ...views(list), views: JSON.stringify({ views: list, names: { 'skos:Concept': 1 } }) })).toThrow(/"names" must map/);
  });

  it('exactly one default view; the file must be a views list', () => {
    expect(() => parseViews(views([{ id: 'a', title: 'A', graph: ['a.rq'] }]))).toThrow(/exactly one view .* \(found 0\)/);
    expect(() => parseViews({ ...views([]), views: '{"views": [], "extra": 1}' })).toThrow(/expected \{ "views"/);
    expect(() => parseViews({ ...views([]), views: '{' })).toThrow(/^views\.json: /);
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
