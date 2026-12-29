import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { linkSpans, presetsApi } from '@/api';
import { runView } from '@/api/rdf/runView.testing';
import { createGraphIndex, subgraphOf } from '../graph/neighbourhood';

const NS = 'http://x.org/#';
const TTL = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
  @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
  :A a owl:Class ; rdfs:label "A" ; rdfs:subClassOf :B , [ a owl:Restriction ; owl:onProperty :p ; owl:someValuesFrom :C ] .
  :B a owl:Class . :C a owl:Class . :D a owl:Class ; owl:equivalentClass [ a owl:Class ; owl:unionOf ( :B :C ) ] .
  :p a owl:ObjectProperty ; rdfs:domain :A ; rdfs:range :C .
  :n a owl:DatatypeProperty ; rdfs:domain :A ; rdfs:range xsd:string .
  :E a owl:Class ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :p ; owl:minQualifiedCardinality "2"^^xsd:nonNegativeInteger ; owl:onClass :C ] .
  :x a owl:NamedIndividual , :A .
  :F a owl:Class ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :n ; owl:hasValue "1"^^xsd:nonNegativeInteger ] .
  :Old a owl:Class ; owl:deprecated true .`;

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
    expect(graph.nodes.filter((n) => n.blank).map((n) => [n.kind, n.label]).sort()).toEqual([['graphol:Cardinality', '(2,-)'], ['graphol:Exists', 'exists'], ['graphol:Exists', 'value'], ['graphol:Union', 'or']]);
    // A literal value is an octagon with its text, an input of its restriction.
    // (urn:graphol:value:…: kept like any named node, also when filters hide other things)
    expect(graph.nodes.find((n) => n.id === 'urn:graphol:value:1')).toMatchObject({ kind: 'graphol:Individual', label: '1' });
    expect(graph.edges.some((e) => e.source === 'urn:graphol:value:1' && e.relation === 'graphol:Input')).toBe(true);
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

  it('"scope": only the entry\'s own axioms (its super class, the restriction, its property and filler), not those pointing at it', async () => {
    const { run, graph } = await graphol(TTL);
    const items = new Set(run.scope('Graphol style', `${NS}A`).map((r) => r.item!));
    const own = (id: string) => items.has(id);
    expect([...items].filter((id) => id.startsWith(NS)).map(short).sort()).toEqual(['A', 'B', 'C', 'p']);
    const drawn = graph.edges.filter((e) => own(e.source) && own(e.target)).map((e) => `${short(e.source)} ${e.relation.replace('graphol:', '')} ${short(e.target)}`);
    expect(drawn).toEqual(expect.arrayContaining(['A Inclusion B', 'A Inclusion _', 'p Input _', 'C Input _']));
    // x is an instance of A and E restricts p: axioms of other entries, not drawn on A's diagram.
    expect(drawn.some((d) => d.startsWith('x ') || d.includes('Membership'))).toBe(false);
  });

  it('disjointness as Graphol draws it: A disjointWith B is A included in "not B" (no disjointness link); in A\'s scope', async () => {
    const text = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
      :A a owl:Class ; owl:disjointWith :B . :B a owl:Class .`;
    const { run, graph } = await graphol(text);
    const not = `urn:graphol:not:${NS}B`;
    expect(graph.nodes.find((n) => n.id === not)).toMatchObject({ kind: 'graphol:Complement', label: 'not' });
    const links = graph.edges.map((e) => `${short(e.source)} ${e.relation.replace('graphol:', '')} ${short(e.target)}${e.up ? ' up' : ''}`);
    expect(links.sort()).toEqual([`A Inclusion ${short(not)} up`, `B Input ${short(not)}`]);
    expect(graph.edges.every((e) => e.from === `${NS}A`)).toBe(true);
    expect(run.scope('Graphol style', `${NS}A`).map((r) => r.item)).toContain(not);
  });

  it('draws only the links the entry\'s own axioms write: not a link between its things that another entry writes', async () => {
    const text = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
      :R a owl:Class . :A a owl:Class ; rdfs:subClassOf :R ; owl:disjointWith :B . :B a owl:Class ; rdfs:subClassOf :R .`;
    const { run, graph } = await graphol(text);
    const rows = run.scope('Graphol style', `${NS}A`);
    const own = new Set(rows.filter((r) => r.own === 'true').map((r) => r.item!));
    expect([...own].map(short)).toEqual(['A']);
    const view = subgraphOf(createGraphIndex(graph), rows.map((r) => r.item!), own);
    const links = view.elements.filter((e) => e.group === 'edges').map((e) => `${short(e.data.source)} ${String(e.data.relation).replace('graphol:', '')} ${short(e.data.target)}`);
    expect(links.sort()).toEqual(['A Inclusion R', `A Inclusion ${short(`urn:graphol:not:${NS}B`)}`, `B Input ${short(`urn:graphol:not:${NS}B`)}`].sort());
  });

  it('a nested restriction: each box has its own inputs only (not the chain\'s flattened copies on the outer node)', async () => {
    const nested = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
      :B a owl:Class . :C a owl:Class . :p a owl:ObjectProperty . :q a owl:ObjectProperty .
      :G a owl:Class ; rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :p ; owl:someValuesFrom [ a owl:Class ;
        owl:intersectionOf ( :B [ a owl:Restriction ; owl:onProperty :q ; owl:someValuesFrom :C ] ) ] ] .`;
    const { graph } = await graphol(nested);
    const label = new Map(graph.nodes.map((n) => [n.id, short(n.id) === '_' ? n.label : short(n.id)]));
    const inputs = (box: string) => graph.edges.filter((e) => e.relation === 'graphol:Input' && label.get(e.target) === box).map((e) => label.get(e.source)).sort();
    const outer = graph.edges.find((e) => short(e.source) === 'G' && e.relation === 'graphol:Inclusion')!.target;
    expect(graph.edges.filter((e) => e.target === outer && e.relation === 'graphol:Input').map((e) => label.get(e.source)).sort()).toEqual(['and', 'p']);
    expect(inputs('and')).toEqual(['B', 'exists']);
  });

  it('"notes": Disjoint with (also AllDisjointClasses) and Used in (other entries\' axioms that name it inside an expression)', async () => {
    const text = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
      :A a owl:Class ; owl:disjointWith :B . :B a owl:Class . :C a owl:Class . :D a owl:Class . :p a owl:ObjectProperty .
      [] a owl:AllDisjointClasses ; owl:members ( :A :C ) .
      :D rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :p ; owl:someValuesFrom :A ] , :A .`;
    const { run } = await graphol(text);
    const rows = run.forPanelNotes('Graphol style', `${NS}A`).map((r) => `${r.label} ${short(r.t!)}`).sort();
    expect(rows).toEqual(['Disjoint with B', 'Disjoint with C', 'Used in D']);
  });

  it('every link of the sample ontology resolves to file lines (its triple, or the node it came from)', async () => {
    const text = readFileSync(new URL('../../../../../samples/example-main.ttl', import.meta.url), 'utf8');
    const { graph, run } = await graphol(text);
    expect(graph.nodes.length).toBeGreaterThan(50);
    expect(graph.edges.filter((e) => !linkSpans(run.model, e).length).map((e) => e.id)).toEqual([]);
    expect(graph.nodes.filter((n) => n.kind === 'resource').map((n) => n.id)).toEqual([]);
  });
});
