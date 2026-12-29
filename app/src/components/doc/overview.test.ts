import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { OntologyModel, SelectRow } from '@/api';
import { runView } from '@/api/rdf/runView.testing';
import { buildOverview, filterOverview, type OverviewItem, type OverviewRows } from './overview';

const NS = 'https://example.org/fairmat/playground#';
let model: OntologyModel;
let view: OverviewRows;

const colorOf = (kind: string) => `color of ${kind}`;
beforeAll(async () => {
  const run = await runView(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'));
  model = run.model;
  view = { rows: run.tree, graph: run.graph, colorOf };
});

const flatten = (items: OverviewItem[]): OverviewItem[] => items.flatMap((i) => [i, ...flatten(i.children ?? [])]);
const leaves = (item: OverviewItem | undefined) => flatten(item?.children ?? []).filter((i) => i.target);
const roots = (item: OverviewItem | undefined) => (item?.children ?? []).map((i) => i.target);

describe('buildOverview from the default tree query (owl/tree.rq)', () => {
  it('groups like the design: Metadata, class roots, one group per kind, then the axiom widget', () => {
    const { items } = buildOverview(model, view);
    expect(items[0]!.label).toBe('Metadata');
    expect(items.map((i) => i.label).slice(-7)).toEqual(['Individuals', 'Object properties', 'Data properties', 'Annotation properties', 'Datatypes', 'Axioms', 'Expressions']);
    expect(items.some((i) => i.target === `${NS}Orphan`)).toBe(true); // root class at top level
  });

  it('lists what the OWL code listed: the class and property roots, every individual', () => {
    const { items } = buildOverview(model, view);
    const byLabel = (label: string) => items.find((i) => i.label === label);
    expect(items.filter((i) => i.kind === 'thing').map((i) => i.target)).toEqual(model.roots.class);
    expect(roots(byLabel('Object properties'))).toEqual(model.roots.objectProperty);
    expect(roots(byLabel('Data properties'))).toEqual(model.roots.datatypeProperty);
    expect(roots(byLabel('Annotation properties'))).toEqual(model.roots.annotationProperty);
    const individuals = Object.values(model.entities).filter((e) => e.kinds.includes('individual'));
    expect(leaves(byLabel('Individuals'))).toHaveLength(individuals.length);
  });

  it('colours each thing by its kind in the view graph', () => {
    const { items } = buildOverview(model, view);
    expect(items.find((i) => i.target === `${NS}Orphan`)!.color).toBe('color of owl:Class');
  });

  it('gives every tree item a unique id, even for classes with several parents', () => {
    const all = flatten(buildOverview(model, view).items);
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length);
    expect(all.filter((i) => i.target === `${NS}CoatedSubstrate`)).toHaveLength(2);
  });

  it('stops at a cycle and marks it instead of recursing', () => {
    const all = flatten(buildOverview(model, view).items);
    const marked = all.filter((i) => i.flags?.includes('cycle'));
    expect(marked.map((i) => i.target)).toContain(`${NS}Specimen`);
    expect(marked.every((i) => !i.children)).toBe(true);
  });

  it('locates the first occurrence of a node with its ancestors', () => {
    const { locate } = buildOverview(model, view);
    const hit = locate.get(`${NS}SingleCrystal`)!;
    expect(hit.itemId.endsWith(`>${NS}SingleCrystal`)).toBe(true);
    expect(hit.ancestors.length).toBeGreaterThan(3);
  });

  it('without rows (query still running or failed): Metadata and the axiom widget only', () => {
    const { items } = buildOverview(model, null);
    expect(items.map((i) => i.label)).toEqual(['Metadata', 'Axioms', 'Expressions']);
  });

  it('a generic query: ?group and ?parent are all it takes; ?label names the item', () => {
    const rows: SelectRow[] = [
      { item: `${NS}a`, group: 'Things', label: 'A' },
      { item: `${NS}b`, group: 'Things', parent: `${NS}a` },
      { item: `${NS}b`, group: 'Things', parent: `${NS}elsewhere` },
    ];
    const things = buildOverview(model, { rows, graph: { nodes: [], edges: [] }, colorOf }).items.find((i) => i.label === 'Things')!;
    expect(things.count).toBe(1);
    expect(things.children!.map((i) => [i.label, i.children?.map((c) => c.target)])).toEqual([['A', [`${NS}b`]]]);
  });
});

describe('filterOverview', () => {
  it('keeps matches and the paths to them, opened', () => {
    const { items } = buildOverview(model, view);
    const result = filterOverview(items, 'single crys')!;
    const all = flatten(result.items);
    expect(result.matches).toBeGreaterThanOrEqual(1);
    expect(all.some((i) => i.target === `${NS}SingleCrystal`)).toBe(true);
    expect(all.some((i) => i.target === `${NS}Orphan`)).toBe(false);
    expect(result.expanded.length).toBeGreaterThan(2); // the class path down to it
  });

  it('matches IRIs too, and returns null for an empty query', () => {
    const { items } = buildOverview(model, view);
    expect(filterOverview(items, 'playground#Coupon')!.matches).toBeGreaterThanOrEqual(1);
    expect(filterOverview(items, '  ')).toBeNull();
  });
});

describe('buildOverview without deprecated entities', () => {
  const targets = (items: OverviewItem[]) => flatten(items).map((i) => i.target);

  it('leaves deprecated classes and properties out only when asked', () => {
    expect(targets(buildOverview(model, view).items)).toEqual(expect.arrayContaining([`${NS}OldSampleType`, `${NS}oldOperator`]));
    const hidden = targets(buildOverview(model, view, { hideDeprecated: true }).items);
    expect(hidden).not.toContain(`${NS}OldSampleType`);
    expect(hidden).not.toContain(`${NS}oldOperator`);
    expect(hidden).toContain(`${NS}Sample`);
  });

  it('moves the children of a hidden class up to its place', async () => {
    const small = await runView(`@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
        :Top a owl:Class . :Old a owl:Class ; rdfs:subClassOf :Top ; owl:deprecated true . :Kept a owl:Class ; rdfs:subClassOf :Old .`);
    const top = buildOverview(small.model, { rows: small.tree, graph: small.graph, colorOf }, { hideDeprecated: true }).items.find((i) => i.target === `${NS}Top`)!;
    expect(top.children!.map((c) => c.target)).toEqual([`${NS}Kept`]);
  });
});
