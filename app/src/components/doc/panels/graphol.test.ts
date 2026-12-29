import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { linkSpans, presetsApi } from '@/api';
import { runView } from '@/api/rdf/runView.testing';

const NS = 'http://x.org/#';
const TTL = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
  @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
  :A a owl:Class ; rdfs:label "A" ; rdfs:subClassOf :B , [ a owl:Restriction ; owl:onProperty :p ; owl:someValuesFrom :C ] .
  :B a owl:Class . :C a owl:Class . :D a owl:Class ; owl:equivalentClass [ a owl:Class ; owl:unionOf ( :B :C ) ] .
  :p a owl:ObjectProperty ; rdfs:domain :A ; rdfs:range :C .
  :n a owl:DatatypeProperty ; rdfs:domain :A ; rdfs:range xsd:string .
  :E a owl:Class ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :p ; owl:minQualifiedCardinality "2"^^xsd:nonNegativeInteger ; owl:onClass :C ] .
  :x a owl:NamedIndividual , :A .`;

const graphol = async (text: string) => {
  const set = await presetsApi.loadPresets();
  const panel = set.base.panels.find((p) => p.title === 'Graphol style')!;
  const run = await runView(text);
  return { panel, run, graph: run.narrowed.panels[panel.query!]!.graph };
};
const short = (id: string) => (id.startsWith(NS) ? id.slice(NS.length) : id.startsWith('urn:graphol:') ? id.replace(NS, '') : '_');

describe('the Graphol panel (owl/graphol.rq: a graph panel with its own draw query and look)', () => {
  it('is config only: a graph panel with its query and style/graphol.css', async () => {
    const { panel } = await graphol(TTL);
    expect([panel.as, panel.style.legend.nodes['graphol:Concept']]).toEqual(['graph', { color: '#FCF4A3', shape: 'rectangle' }]);
  });

  it('entities by their Graphol shape, restriction and operator boxes, domain and range boxes', async () => {
    const { graph } = await graphol(TTL);
    const kinds = Object.fromEntries(graph.nodes.filter((n) => !n.blank).map((n) => [short(n.id), n.kind]));
    expect(kinds).toMatchObject({ A: 'graphol:Concept', p: 'graphol:Role', n: 'graphol:Attribute', x: 'graphol:Individual', 'urn:graphol:domain:p': 'graphol:Domain', 'urn:graphol:range:p': 'graphol:Range' });
    expect(graph.nodes.find((n) => n.id.endsWith('XMLSchema#string'))?.kind).toBe('graphol:ValueDomain');
    expect(graph.nodes.filter((n) => n.blank).map((n) => [n.kind, n.label]).sort()).toEqual([['graphol:Cardinality', '(2,-)'], ['graphol:Exists', 'exists'], ['graphol:Union', 'or']]);
    const links = graph.edges.map((e) => `${short(e.source)} ${e.relation.replace('graphol:', '')} ${short(e.target)}${e.up ? ' ↑' : ''}`);
    expect(links).toEqual(expect.arrayContaining([
      'A Inclusion B ↑',
      'A Inclusion _ ↑', // into the restriction box
      'p Input _', // its property
      'C Input _', // its filler
      'D Equivalence _',
      'B Input _', // the union's operands
      'x Membership A',
      'p Input urn:graphol:domain:p',
      'urn:graphol:domain:p Inclusion A ↑',
      'urn:graphol:range:p Inclusion C ↑',
    ]));
  });

  it('every link of the sample ontology resolves to file lines (its triple, or the node it came from)', async () => {
    const text = readFileSync(new URL('../../../../../samples/example-main.ttl', import.meta.url), 'utf8');
    const { graph, run } = await graphol(text);
    expect(graph.nodes.length).toBeGreaterThan(50);
    expect(graph.edges.filter((e) => !linkSpans(run.model, e).length).map((e) => e.id)).toEqual([]);
    expect(graph.nodes.filter((n) => n.kind === 'resource').map((n) => n.id)).toEqual([]);
  });
});
