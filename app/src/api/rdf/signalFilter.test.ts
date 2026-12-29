import { describe, expect, it } from 'vitest';
import { runView } from './runView.testing';

const NS = 'http://x.org/#';
const REP = 'https://taxonomy.fairmat-nfdi.eu/vocab/representation#';
const TTL = `@prefix : <${NS}> . @prefix rep: <${REP}> . @prefix owl: <http://www.w3.org/2002/07/owl#> .
  @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
  rep:Representation a owl:Class . rep:Scalar a owl:Class ; rdfs:subClassOf rep:Representation .
  rep:HasRepresentation a owl:ObjectProperty . rep:HasSignal a owl:ObjectProperty . rep:HasComponentQuantityKind a owl:ObjectProperty .
  :CurSub a owl:Class ; rdfs:subClassOf :Cur .
  :Prop a owl:Class . :Elec a owl:Class ; rdfs:subClassOf :Prop . :Mag a owl:Class ; rdfs:subClassOf :Prop .
  :Cur a owl:Class ; rdfs:subClassOf :Elec , [ a owl:Restriction ; owl:onProperty rep:HasRepresentation ; owl:someValuesFrom [ a owl:Class ;
    owl:intersectionOf ( rep:Scalar [ a owl:Restriction ; owl:onProperty rep:HasSignal ; owl:someValuesFrom
      [ a owl:Restriction ; owl:onProperty rep:HasComponentQuantityKind ; owl:hasValue :Current ] ] ) ] ] .`;

describe('the "Only with signal" filter (filters/fairmat/nomad-only-signal.rq)', () => {
  it('hides the classes of the signal hierarchy that are not a signal class, nor above or below one; other hierarchies stay', async () => {
    const run = await runView(TTL);
    expect(run.hides['only-signal']!.map((r) => r.item)).toEqual([`${NS}Mag`]);
    // Off by default; switched on, the class is gone from the graph.
    expect(run.narrowed.graph.nodes.some((n) => n.id === `${NS}Mag`)).toBe(true);
    const on = await runView(TTL, undefined, { hiding: ['no-deprecated', 'only-signal'], lang: null });
    expect(on.narrowed.graph.nodes.some((n) => n.id === `${NS}Mag`)).toBe(false);
    expect(on.narrowed.graph.nodes.some((n) => n.id === `${REP}Scalar`)).toBe(true);
  });
});
