import { parse } from 'oxigraph';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from './errors';
import type { LoadedSource } from './ontology';
import { toTriples, type RdfEngine } from './rdf/adaptor';
import { checkRule, MAX_PRESET_FILE } from './rdf/presets';

const files = new Map<string, string>();
const reads: Array<{ path: string; how: string }> = [];
vi.mock('./github/repository', () => {
  const read = (how: string) => async (path: string) => {
    reads.push({ path, how });
    const content = files.get(path);
    if (content === undefined) throw new AppError('NOT_FOUND', `${path} was not found.`);
    return { path, content };
  };
  return { getPublicFile: read('raw'), getFile: read('api') };
});
const presetsModule = await import('./presets');
const { PRESET_FILES } = presetsModule;
/** The browser parses JSON-LD with Oxigraph in the SPARQL worker; here Oxigraph for node does the same. */
const oxigraph: RdfEngine = async (text, mediaType, baseIRI) => toTriples(parse(text, { format: mediaType, base_iri: baseIRI }));
const loadPresets: typeof presetsModule.loadPresets = (source, read) => presetsModule.loadPresets(source, read, oxigraph);

const source: LoadedSource = { owner: 'org', repo: 'onto', branch: 'main', path: 'main.ttl', commit: 'abc' };
/** One preset shape (JSON-LD node); `requires` = the base it adds to. */
const shape = (id: string, title: string, requires?: string) => ({
  '@id': `#${id}`,
  '@type': 'sh:NodeShape',
  'dcterms:title': title,
  ...(requires ? { 'dcterms:requires': requires } : {}),
  'sh:rule': { '@type': 'sh:SPARQLRule', 'sh:construct': 'CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }' },
});
/** A preset file (JSON-LD) with these shapes. */
const file = (...shapes: object[]) =>
  JSON.stringify({ '@context': { sh: 'http://www.w3.org/ns/shacl#', dcterms: 'http://purl.org/dc/terms/', 'dcterms:requires': { '@type': '@id' } }, '@graph': shapes });

beforeEach(() => {
  files.clear();
  reads.length = 0;
});

describe('loadPresets: from the ontology repository, else built in', () => {
  it('no preset files in the repository: the built-in OWL base and presets, no warning', async () => {
    const set = await loadPresets(source, 'anonymous');
    expect(set.origin).toEqual({ base: 'built-in', presets: 'built-in' });
    expect([set.base.id, ...set.presets.map((p) => p.id)]).toEqual(['owl', 'taxonomy', 'nomad']);
    expect(set.warning).toBeNull();
    expect(reads).toEqual([
      { path: PRESET_FILES.base, how: 'raw' },
      { path: PRESET_FILES.presets, how: 'raw' },
      { path: PRESET_FILES.style, how: 'raw' },
    ]);
    expect(set.style.rules).toEqual([]);
  });

  it("the repository's style sheet (graph-presets/style.json), with what was dropped as a warning", async () => {
    files.set(PRESET_FILES.style, JSON.stringify([{ selector: "node[kind = 'class']", style: { 'background-color': '#123456', 'background-image': 'url(x.png)' } }]));
    const set = await loadPresets(source, 'anonymous');
    expect(set.style.rules).toEqual([{ selector: "node[kind = 'class']", style: { 'background-color': '#123456' } }]);
    expect(set.style.legend.nodes.class).toEqual({ color: '#123456' });
    expect(set.warning).toContain('background-image not allowed');
  });

  it('a style.json that is not JSON: the default look, with a warning', async () => {
    files.set(PRESET_FILES.style, '{ nope');
    const set = await loadPresets(source, 'anonymous');
    expect(set.style.rules).toEqual([]);
    expect(set.warning).toContain('graph-presets/style.json not used');
  });

  it("the repository's own presets (here on the built-in base), resolving dcterms:requires", async () => {
    files.set(PRESET_FILES.presets, file(shape('hu', 'HU view', 'base.jsonld#owl'), shape('flat', 'Flat')));
    const set = await loadPresets(source, 'anonymous');
    expect(set.origin).toEqual({ base: 'built-in', presets: 'repository' });
    expect(set.presets.map((p) => [p.id, p.base?.id])).toEqual([
      ['hu', 'owl'],
      ['flat', undefined],
    ]);
  });

  it("the repository's own base: a preset requiring the OWL base no longer adds to it", async () => {
    files.set(PRESET_FILES.base, file(shape('skos', 'Concepts')));
    files.set(PRESET_FILES.presets, file(shape('hu', 'HU view', 'base.jsonld#skos'), shape('o', 'O', 'base.jsonld#owl')));
    const set = await loadPresets(source, 'authenticated');
    expect(set.base.id).toBe('skos');
    expect(set.presets.map((p) => [p.id, p.base?.id])).toEqual([
      ['hu', 'skos'],
      ['o', undefined],
    ]);
    expect(reads.every((r) => r.how === 'api')).toBe(true); // signed in: read like the ontology file
  });

  it('files sit next to the ontology file', async () => {
    await loadPresets({ ...source, path: 'ontology/main.ttl' }, 'anonymous');
    expect(reads.map((r) => r.path)).toEqual([`ontology/${PRESET_FILES.base}`, `ontology/${PRESET_FILES.presets}`, `ontology/${PRESET_FILES.style}`]);
  });

  it('a broken, empty or too large repository file: the built-in one, with a warning', async () => {
    files.set(PRESET_FILES.base, '{ "@id": ');
    files.set(PRESET_FILES.presets, 'x'.repeat(MAX_PRESET_FILE + 1));
    const set = await loadPresets(source, 'anonymous');
    expect(set.origin).toEqual({ base: 'built-in', presets: 'built-in' });
    expect(set.warning).toMatch(/^Built-in graph presets used instead: graph-presets\/base.jsonld: .* · graph-presets\/presets.jsonld: .*larger than 256 KB/);
  });

  it('no source (or no read access): built in, nothing read', async () => {
    expect((await loadPresets(null, null)).origin.presets).toBe('built-in');
    expect((await loadPresets({ ...source, commit: null }, 'anonymous')).origin.presets).toBe('built-in');
    expect(reads).toEqual([]);
  });
});

describe('checkRule: limits for rules from any repository', () => {
  it('CONSTRUCT runs', () => {
    expect(checkRule('PREFIX x: <http://x/#a> CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }')).toBeNull();
  });
  it('SERVICE is refused anywhere, also in a comment or string (it cannot be hidden)', () => {
    expect(checkRule('CONSTRUCT { ?s ?p ?o } WHERE { SERVICE <http://evil/sparql> { ?s ?p ?o } }')).toMatch(/SERVICE/);
    expect(checkRule("CONSTRUCT { ?s ?p ?o } WHERE { # it's\n service <http://x> { ?s ?p ?o } }")).toMatch(/SERVICE/);
  });
  it('other query kinds are refused', () => {
    expect(checkRule('SELECT * WHERE { ?s ?p ?o }')).toMatch(/only CONSTRUCT/);
  });
});
