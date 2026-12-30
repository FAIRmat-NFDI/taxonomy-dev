import { describe, expect, it } from 'vitest';
import { loadPresets, selectView, type PresetSet } from '../presets';
import { runView } from './runView.testing';

const NS = 'http://x.org/#';
const TTL = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
  :A a owl:Class . :B a owl:Class ; rdfs:subClassOf :A , [ a owl:Restriction ; owl:onProperty :p ; owl:someValuesFrom :A ] .
  :p a owl:ObjectProperty . :x a owl:NamedIndividual , :B . :note rdfs:comment "untyped" .`;

// Every base, and each with every filter that fits it on.
const everyView = (set: PresetSet) => [...set.bases, ...set.bases.map((b) => selectView(set, b.id, set.filters.map((f) => f.id)).view).filter((v) => v.base)];
const base = async (id: string) => runView(TTL, (await loadPresets()).bases.find((b) => b.id === id));
const short = (id?: string) => id?.replace(NS, '');

describe('each base its own tree and chips, from its one output (no OWL groups outside the OWL base)', () => {
  it('OWL: Metadata first, classes at the top, properties in their folder, a restriction under Expressions (not a parent)', async () => {
    const run = await base('owl');
    const rows = (id: string) => run.narrowed.tree!.filter((r) => r.item === `${NS}${id}`).map((r) => [r.group ?? null, short(r.parent) ?? null]);
    expect(rows('B')).toEqual([[null, 'A']]);
    expect(rows('p')).toEqual([['Object properties', null]]);
    expect(rows('x')).toEqual([['Individuals', null]]);
    const restriction = run.narrowed.tree!.find((r) => r.group === 'Expressions/Restrictions');
    // Drawn as a labelled link (p some A), so listed only: named by the view.
    expect([run.graph.nodes.some((n) => n.id === restriction?.item), run.labels[restriction!.item!]]).toEqual([false, 'p some A']);
    expect(run.narrowed.tree!.some((r) => r.parent === restriction!.item)).toBe(false);
  });

  it('every built-in view: what the tree and the chips list is drawn, or listed on purpose (?drawn false)', async () => {
    for (const view of everyView(await loadPresets())) {
      const run = await runView(TTL, view);
      const drawn = new Set(run.graph.nodes.map((n) => n.id));
      const named = new Set(Object.keys(run.labels));
      expect(run.chips.every((r) => drawn.has(r.item!)), view.id).toBe(true);
      expect(run.narrowed.tree!.every((r) => drawn.has(r.item!) || named.has(r.item!)), view.id).toBe(true);
      expect(run.graph.nodes.filter((n) => !n.external && !n.blank).every((n) => run.narrowed.tree!.some((r) => r.item === n.id)), view.id).toBe(true);
    }
  });

  it('a filter that adds to the chain reaches the tree and the chips too', async () => {
    const taxonomy = (await loadPresets()).bases.find((b) => b.id === 'taxonomy')!;
    const extra = `PREFIX owl: <http://www.w3.org/2002/07/owl#> PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
      CONSTRUCT { <${NS}x> a owl:Class ; rdfs:subClassOf <${NS}B> } WHERE {}`;
    const run = await runView(TTL, { ...taxonomy, rules: [...taxonomy.rules, extra] });
    expect(run.narrowed.tree!.find((r) => r.item === `${NS}x`)?.parent).toBe(`${NS}B`);
    expect(run.narrowed.chips!.some((r) => r.item === `${NS}x`)).toBe(true);
  });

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
