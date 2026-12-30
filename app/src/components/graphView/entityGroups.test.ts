import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OntologyGraph, SelectRow } from '@/api';
import { runView } from '@/api/rdf/runView.testing';
import { chipCount, chipGroups, filterChipGroups } from './entityGroups';

let rows: SelectRow[];
let shownRows: SelectRow[] | null;
let graph: OntologyGraph;
beforeAll(async () => {
  ({ chips: rows, graph, narrowed: { chips: shownRows } } = await runView(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8')));
});

describe('chipGroups from the default base\'s draw rows (derive.ts chipRows)', () => {
  it('lists the named things drawn, by their tree folder, else their kind (as counted for /doc), sorted by label', () => {
    const g = chipGroups(rows, graph);
    expect(g.map((x) => [x.title, x.items.length])).toEqual([
      ['Class', 35],
      ['Individuals', 12],
      ['Object properties', 21],
      ['Data properties', 13],
      ['Annotation properties', 6],
      ['Datatypes', 5],
    ]);
    expect(g[0]!.items.length).toBeGreaterThan(15);
    const labels = g[0]!.items.map((c) => c.label.toLowerCase());
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
  });

  it('leaves deprecated entities out at first (the hiding filter applies to the rows)', () => {
    const ids = (g: ReturnType<typeof chipGroups>) => g.flatMap((x) => x.items.map((c) => c.id));
    const old = ['https://example.org/fairmat/playground#OldSampleType', 'https://example.org/fairmat/playground#oldOperator'];
    expect(ids(chipGroups(rows, graph))).toEqual(expect.arrayContaining(old));
    expect(ids(chipGroups(shownRows!, graph)).filter((id) => old.includes(id))).toEqual([]);
    expect(chipCount(chipGroups(shownRows!, graph))).toBe(chipCount(chipGroups(rows, graph)) - old.length);
  });

  it('a generic query: one group per ?group in row order, named by ?label', () => {
    const g = chipGroups([{ item: 'urn:x:b', group: 'B' }, { item: 'urn:x:a', group: 'A', label: 'Alpha' }, { item: 'urn:x:b', group: 'B' }], { nodes: [], edges: [] });
    expect(g).toEqual([
      { title: 'B', items: [{ id: 'urn:x:b', label: 'urn:x:b' }] },
      { title: 'A', items: [{ id: 'urn:x:a', label: 'Alpha' }] },
    ]);
  });

  it('filters all groups with one query (label, CURIE or IRI)', () => {
    const g = chipGroups(rows, graph);
    const f = filterChipGroups(g, 'SAMPLE');
    expect(f[0]!.items.some((c) => c.label === 'sample')).toBe(true);
    expect(chipCount(f)).toBeLessThan(chipCount(g));
    expect(filterChipGroups(g, '  ')).toBe(g);
    expect(chipCount(filterChipGroups(g, 'zzz-no-match'))).toBe(0);
  });
});
