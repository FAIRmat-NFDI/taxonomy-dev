import { parse } from 'oxigraph';
import { describe, expect, it } from 'vitest';
import { APP_PRESET_FILES, loadPresets as load, type PresetFiles } from './presets';
import { toTriples, type RdfEngine } from './rdf/adaptor';
import { checkRule } from './rdf/presets';

/** The browser parses JSON-LD with Oxigraph in the SPARQL worker; here Oxigraph for node does the same. */
const oxigraph: RdfEngine = async (text, mediaType, baseIRI) => toTriples(parse(text, { format: mediaType, base_iri: baseIRI }));
const loadPresets = (files: Partial<PresetFiles> = {}) => load(oxigraph, { ...APP_PRESET_FILES, ...files });

const CONTEXT = { sh: 'http://www.w3.org/ns/shacl#', dcterms: 'http://purl.org/dc/terms/', 'dcterms:requires': { '@type': '@id' } };
/** One preset shape (JSON-LD node); `requires` = the base it adds to. */
const shape = (id: string, title: string, requires?: string) => ({
  '@id': `#${id}`,
  '@type': 'sh:NodeShape',
  'dcterms:title': title,
  ...(requires ? { 'dcterms:requires': requires } : {}),
  'sh:rule': { '@type': 'sh:SPARQLRule', 'sh:construct': 'CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }' },
});
/** A preset file (JSON-LD) with these nodes. */
const file = (...nodes: object[]) => JSON.stringify({ '@context': CONTEXT, '@graph': nodes });

describe('loadPresets: the app\'s own files (src/api/presets/), not the ontology repository', () => {
  it('the OWL base and the NOMAD and Taxonomy chips, no profile, the default look, no warning', async () => {
    const set = await loadPresets();
    expect([set.base.id, ...set.presets.map((p) => p.id)]).toEqual(['owl', 'taxonomy', 'nomad']);
    expect(set.presets.find((p) => p.id === 'nomad')?.base?.id).toBe('owl');
    expect(set.presets.find((p) => p.id === 'taxonomy')?.base).toBeUndefined();
    expect(set.profile).toBeNull(); // the OWL 2 code decides what things are
    expect(set.style.rules).toEqual([]);
    expect(set.warning).toBeNull();
  });

  it('style.css: kept rules, what was dropped as a warning', async () => {
    const set = await loadPresets({ style: "node[kind = 'class'] { background-color: #123456; background-image: url(x.png) } @import url(x.css);" });
    expect(set.style.rules).toEqual([{ selector: "node[kind = 'class']", style: { 'background-color': '#123456' } }]);
    expect(set.warning).toMatch(/^style\.css: .*background-image/);
  });

  it('kind shapes in base.jsonld become the profile; a chip adds to that base', async () => {
    const kind = { '@id': '#Concept', '@type': 'sh:NodeShape', 'sh:name': 'Concept', 'sh:targetClass': { '@id': 'http://www.w3.org/2004/02/skos/core#Concept' } };
    const set = await loadPresets({ base: file(shape('skos', 'Concepts'), kind), presets: file(shape('hu', 'HU view', 'base.jsonld#skos'), shape('flat', 'Flat')) });
    expect(set.base.id).toBe('skos');
    expect(set.profile?.kinds.map((k) => k.name)).toEqual(['Concept']);
    expect(set.presets.map((p) => [p.id, p.base?.id])).toEqual([
      ['hu', 'skos'],
      ['flat', undefined],
    ]);
  });

  it('a base file without a view is an error', async () => {
    await expect(loadPresets({ base: file() })).rejects.toThrow(/no view/);
  });
});

describe('checkRule: limits for every rule', () => {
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
