import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OntologyGraph, OntologyModel, SelectRow } from '@/api';
import { runView } from '@/api/rdf/runView.testing';
import { chipCount, chipGroups, filterChipGroups } from './entityGroups';

let model: OntologyModel;
let rows: SelectRow[];
let graph: OntologyGraph;
beforeAll(async () => {
  ({ model, chips: rows, graph } = await runView(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8')));
});

describe('chipGroups from the default chips query (owl/chips.rq)', () => {
  it('lists classes and object / data properties (as counted for /doc), sorted by label', () => {
    const g = chipGroups(model, rows, graph);
    expect(g.map((x) => [x.title, x.items.length])).toEqual([
      ['Classes', model.stats.entities.class],
      ['Object properties', model.stats.entities.objectProperty],
      ['Data properties', model.stats.entities.datatypeProperty],
    ]);
    expect(g[0]!.items.length).toBeGreaterThan(15);
    const labels = g[0]!.items.map((c) => c.label.toLowerCase());
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
  });

  it('leaves deprecated entities out only when asked', () => {
    const ids = (g: ReturnType<typeof chipGroups>) => g.flatMap((x) => x.items.map((c) => c.id));
    const old = Object.values(model.entities).filter((e) => e.declared && e.deprecated).map((e) => e.iri);
    expect(old.length).toBeGreaterThan(0);
    expect(ids(chipGroups(model, rows, graph))).toEqual(expect.arrayContaining(old));
    expect(ids(chipGroups(model, rows, graph, true)).filter((id) => old.includes(id))).toEqual([]);
    expect(chipCount(chipGroups(model, rows, graph, true))).toBe(chipCount(chipGroups(model, rows, graph)) - old.length);
  });

  it('a generic query: one group per ?group in row order, named by ?label', () => {
    const g = chipGroups(model, [{ item: 'urn:x:b', group: 'B' }, { item: 'urn:x:a', group: 'A', label: 'Alpha' }, { item: 'urn:x:b', group: 'B' }], { nodes: [], edges: [] });
    expect(g).toEqual([
      { title: 'B', items: [{ id: 'urn:x:b', label: 'urn:x:b', curie: 'urn:x:b' }] },
      { title: 'A', items: [{ id: 'urn:x:a', label: 'Alpha', curie: 'urn:x:a' }] },
    ]);
  });

  it('filters all groups with one query (label, CURIE or IRI)', () => {
    const g = chipGroups(model, rows, graph);
    const f = filterChipGroups(g, 'SAMPLE');
    expect(f[0]!.items.some((c) => c.label === 'sample')).toBe(true);
    expect(chipCount(f)).toBeLessThan(chipCount(g));
    expect(filterChipGroups(g, '  ')).toBe(g);
    expect(chipCount(filterChipGroups(g, 'zzz-no-match'))).toBe(0);
  });
});
