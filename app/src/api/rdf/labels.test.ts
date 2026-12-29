import { describe, expect, it } from 'vitest';
import { runView } from './runView.testing';

const NS = 'https://example.org/t#';
// One anonymous expression of each kind, each the only thing a named class points at (so the graph draws it).
const TTL = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
:Atom a owl:Class ; rdfs:label "atom" . :Film a owl:Class . :Layer a owl:Class . :Gas a owl:Class .
:hasPart a owl:ObjectProperty ; rdfs:label "has part" . :size a owl:DatatypeProperty . :state a owl:DatatypeProperty .
:a1 a owl:NamedIndividual . :a2 a owl:NamedIndividual .
:Some rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :hasPart ; owl:someValuesFrom :Atom ] .
:Exactly rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :hasPart ; owl:qualifiedCardinality 2 ; owl:onClass :Layer ] .
:Max rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :size ; owl:maxCardinality 3 ] .
:Value rdfs:subClassOf [ a owl:Restriction ; owl:onProperty :state ; owl:hasValue "gas" ] .
:Inverse rdfs:subClassOf [ a owl:Restriction ; owl:onProperty [ owl:inverseOf :hasPart ] ; owl:someValuesFrom :Film ] .
:Or owl:equivalentClass [ a owl:Class ; owl:unionOf ( :Film :Layer :Atom ) ] .
:And owl:equivalentClass [ a owl:Class ; owl:intersectionOf ( :Gas [ a owl:Restriction ; owl:onProperty :hasPart ; owl:someValuesFrom :Atom ] ) ] .
:Not owl:equivalentClass [ a owl:Class ; owl:complementOf :Gas ] .
:One owl:equivalentClass [ a owl:Class ; owl:oneOf ( :a2 :a1 ) ] .
:size rdfs:range [ a rdfs:Datatype ; owl:onDatatype xsd:decimal ; owl:withRestrictions ( [ xsd:minInclusive 0 ] [ xsd:maxInclusive 14 ] ) ] .
:Spare a owl:Class . :Some :spare [ a :Spare ; rdfs:label "borrowed" ] .`;

describe('owl/labels.rq: names of anonymous expressions, in SPARQL', () => {
  it('one level deep, things by label (else the end of the IRI), lists in order; nested expressions as "…"', async () => {
    const { graph } = await runView(TTL);
    const blanks = graph.nodes.filter((n) => n.blank).map((n) => n.label).sort();
    expect(blanks).toEqual(
      expect.arrayContaining([
        'Film or Layer or atom',
        'Gas and …',
        '{a2, a1}',
        'not Gas',
        'decimal[>= 0, <= 14]',
        '(inverse has part) some Film',
        'size max 3',
        '[Spare: borrowed]',
      ]),
    );
    // Restrictions on named things are drawn as labelled links instead (restrictions.rq).
    const links = graph.edges.map((e) => e.label);
    expect(links).toEqual(expect.arrayContaining(['has part some', 'has part exactly 2']));
    expect(graph.nodes.some((n) => n.label === '[ ]')).toBe(false);
  });

  it('axioms about several things, named like the former code: members in order, negative and annotated assertions', async () => {
    const { labels } = await runView(`@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
      :Film a owl:Class . :Gas a owl:Class ; rdfs:label "gas" . :a1 a owl:NamedIndividual . :a2 a owl:NamedIndividual . :p a owl:ObjectProperty .
      [] a owl:AllDisjointClasses ; owl:members ( :Gas :Film ) .
      [] a owl:AllDifferent ; owl:distinctMembers ( :a2 :a1 ) .
      [] a owl:NegativePropertyAssertion ; owl:sourceIndividual :a1 ; owl:assertionProperty :p ; owl:targetIndividual :a2 .
      [] a owl:Axiom ; owl:annotatedSource :Film ; owl:annotatedProperty rdfs:subClassOf ; owl:annotatedTarget :Gas ; rdfs:comment "why" .`);
    expect(Object.values(labels)).toEqual(expect.arrayContaining(['DisjointClasses(gas, Film)', 'DifferentIndividuals(a2, a1)', 'not (a1 p a2)', 'Film subClassOf gas']));
  });

  it('a restriction without a filler names no other thing', async () => {
    const { graph } = await runView(TTL);
    expect(graph.nodes.find((n) => n.label.startsWith('size max'))?.label).toBe('size max 3');
    expect(graph.nodes.find((n) => n.label.startsWith('state value'))?.label).toBe('state value "gas"');
  });
});
