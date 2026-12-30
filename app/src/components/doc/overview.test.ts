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
  view = { rows: run.tree, graph: run.graph, labels: run.labels, colorOf };
});

const flatten = (items: OverviewItem[]): OverviewItem[] => items.flatMap((i) => [i, ...flatten(i.children ?? [])]);
const leaves = (item: OverviewItem | undefined) => flatten(item?.children ?? []).filter((i) => i.target);
const roots = (item: OverviewItem | undefined) => (item?.children ?? []).map((i) => i.target);

describe('buildOverview from the default base\'s draw rows (owl/draw.rq, derive.ts treeRows)', () => {
  it('groups like the design: Metadata, class roots, one group per kind, axioms and expressions', () => {
    const { items } = buildOverview(model, view);
    expect(items[0]!.label).toBe('Metadata');
    expect(items.map((i) => i.label).slice(-7)).toEqual(['Individuals', 'Object properties', 'Data properties', 'Annotation properties', 'Datatypes', 'Axioms', 'Expressions']);
    expect(items.some((i) => i.target === `${NS}Orphan`)).toBe(true); // root class at top level
  });

  // The counts the former OWL code gave on the sample (model.roots, its individuals, axioms and top-level expressions).
  it('lists what the OWL code listed: the class and property roots, every individual', () => {
    const { items } = buildOverview(model, view);
    const byLabel = (label: string) => items.find((i) => i.label === label);
    expect(items.filter((i) => i.kind === 'thing')).toHaveLength(16);
    expect(roots(byLabel('Object properties'))).toHaveLength(18);
    expect(roots(byLabel('Data properties'))).toHaveLength(12);
    expect(roots(byLabel('Annotation properties'))).toHaveLength(6);
    expect(leaves(byLabel('Individuals'))).toHaveLength(13);
  });

  it('the axioms and anonymous expressions, by kind in nested groups, named by the labels query', () => {
    const { items } = buildOverview(model, view);
    const counts = (label: string) => items.find((i) => i.label === label)!.children!.map((g) => [g.label, g.count]);
    expect(counts('Axioms')).toEqual([
      ['Disjoint classes', 1], ['General class axioms', 1], ['Disjoint properties', 2], ['Different individuals', 1], ['Negative assertions', 2], ['Annotated axioms', 2],
    ]);
    expect(counts('Expressions')).toEqual([['Restrictions', 15], ['Intersections', 6], ['Unions', 3], ['Enumerations', 2], ['Data ranges', 2], ['Anonymous individuals', 1]]);
    expect(items.find((i) => i.label === 'Axioms')!.count).toBe(9);
    expect(flatten(items).some((i) => i.label === 'has component some layer')).toBe(true);
  });

  it('Metadata: listing rows (?drawn false): the ontology, then its imports', () => {
    const metadata = buildOverview(model, view).items[0]!.children!;
    expect(metadata[0]).toMatchObject({ kind: 'thing', label: 'Taxonomy Playground showcase', target: 'https://example.org/fairmat/playground' });
    expect(metadata[1]).toMatchObject({ kind: 'group', label: 'Imports' });
    expect(roots(metadata[1])).toEqual(['http://purl.obolibrary.org/obo/bfo.owl']);
    expect(metadata.filter((i) => i.target === 'https://example.org/fairmat/playground')).toHaveLength(1); // one row, though it has two titles (en, de)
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

  it('without rows (query still running or failed): nothing (the core adds no groups of its own)', () => {
    const { items } = buildOverview(model, null);
    expect(items).toEqual([]);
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

describe('buildOverview with the things filters hide', () => {
  const targets = (items: OverviewItem[]) => flatten(items).map((i) => i.target);

  it('leaves hidden things out (deprecated at first), and strikes through those shown that start hidden', async () => {
    const old = [`${NS}OldSampleType`, `${NS}oldOperator`];
    expect(targets(buildOverview(model, view).items)).toEqual(expect.arrayContaining(old));
    const { narrowed } = await runView(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'));
    expect([...narrowed.hidden].sort()).toEqual(old.sort());
    const struck = flatten(buildOverview(model, view, { hidden: new Set(), struck: narrowed.struck }).items).filter((i) => i.flags?.includes('struck'));
    expect(struck.map((i) => i.target).sort()).toEqual(old.sort());
    const hidden = targets(buildOverview(model, view, narrowed).items);
    expect(hidden).not.toContain(`${NS}OldSampleType`);
    expect(hidden).not.toContain(`${NS}oldOperator`);
    expect(hidden).toContain(`${NS}Sample`);
  });

  it('moves the children of a hidden class up to its place', async () => {
    const small = await runView(`@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
        :Top a owl:Class . :Old a owl:Class ; rdfs:subClassOf :Top ; owl:deprecated true . :Kept a owl:Class ; rdfs:subClassOf :Old .`);
    const top = buildOverview(small.model, { rows: small.tree, graph: small.graph, colorOf }, small.narrowed).items.find((i) => i.target === `${NS}Top`)!;
    expect(top.children!.map((c) => c.target)).toEqual([`${NS}Kept`]);
  });
});
