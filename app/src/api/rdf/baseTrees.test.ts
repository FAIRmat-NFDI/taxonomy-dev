import { describe, expect, it } from 'vitest';
import { loadPresets } from '../presets';
import { runView } from './runView.testing';

const NS = 'http://x.org/#';
const TTL = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
  :A a owl:Class . :B a owl:Class ; rdfs:subClassOf :A , [ a owl:Restriction ; owl:onProperty :p ; owl:someValuesFrom :A ] .
  :p a owl:ObjectProperty . :x a owl:NamedIndividual , :B . :note rdfs:comment "untyped" .`;

const base = async (id: string) => runView(TTL, (await loadPresets()).bases.find((b) => b.id === id));
const short = (id?: string) => id?.replace(NS, '');

describe('each base its own tree and chips (no OWL groups outside the OWL base)', () => {
  it('Taxonomy: only the class hierarchy', async () => {
    const run = await base('taxonomy');
    expect(run.narrowed.tree!.map((r) => [short(r.item), short(r.parent), r.group ?? null]).sort()).toEqual([['A', undefined, null], ['B', 'A', null]]);
    expect(run.narrowed.chips!.map((r) => short(r.item)).sort()).toEqual(['A', 'B']);
  });

  it('RDF: every named subject, by its type', async () => {
    const run = await base('rdf');
    const groups = Object.fromEntries(run.narrowed.tree!.map((r) => [`${short(r.item)} ${r.group}`, true]));
    expect(Object.keys(groups).sort()).toEqual(['A Class', 'B Class', 'note Untyped', 'p ObjectProperty', 'x B', 'x NamedIndividual']);
  });
});
