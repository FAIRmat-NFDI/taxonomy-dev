import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPresets, type PresetSet, selectView } from '../presets';
import { applyFacets, effectiveChoice, facetGroups, hiddenItems } from './facets';
import { runView } from './runView.testing';
import type { SelectRow } from './sparqlResult';

/** Every base, and each with every filter it takes switched on. */
const everyView = (set: PresetSet) => [...set.bases, ...set.bases.map((b) => selectView(set, b.id, set.filters.map((f) => f.id)).view).filter((v) => v.base)];

const NS = 'https://example.org/f#';
const LANG = { lang: { title: 'Language', varies: ['label', 'value'] } };
const PREFIXES = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .`;
const TTL = `${PREFIXES}
:Energy a owl:Class ; rdfs:label "Energy"@en , "Energie"@de .
:Current a owl:Class ; rdfs:label "Current"@en ; rdfs:subClassOf :Energy .
:Plain a owl:Class ; rdfs:label "Plain" , "Schlicht"@de .
:Old a owl:Class ; owl:deprecated true ; rdfs:subClassOf :Energy .`;

describe('facets: the UI picks among the rows SPARQL gave (no query runs again)', () => {
  it('applyFacets: a hidden thing\'s rows go (any column, or the columns named); a column keeps one value per thing', () => {
    const rows: SelectRow[] = [
      { item: 'urn:a', label: 'A', lang: 'en' },
      { item: 'urn:a', label: 'Ä', lang: 'de' },
      { item: 'urn:b', label: 'B' },
      { item: 'urn:b', label: 'Be', lang: 'de' },
      { item: 'urn:c', label: 'C', lang: 'fr' },
      { item: 'urn:d', parent: 'urn:c', label: 'D' },
    ];
    const labels = (r: typeof rows) => r.map((x) => x.label);
    expect(labels(applyFacets(rows, new Set(), { lang: 'de' }, LANG))).toEqual(['Ä', 'Be', 'C', 'D']);
    // Not there: the rows without a value, else the first row's value.
    expect(labels(applyFacets(rows, new Set(), { lang: 'en' }, LANG))).toEqual(['A', 'B', 'C', 'D']);
    expect(labels(applyFacets(rows, new Set(), {}, LANG))).toEqual(['A', 'B', 'C', 'D']);
    // A column no view names as a facet is left alone.
    expect(applyFacets(rows, new Set(), { lang: 'de' })).toEqual(rows);
    expect(labels(applyFacets(rows, new Set(['urn:c'])))).toEqual(['A', 'Ä', 'B', 'Be']);
    expect(labels(applyFacets(rows, new Set(['urn:c']), {}, {}, ['item']))).toEqual(['A', 'Ä', 'B', 'Be', 'D']);
  });

  it('facetGroups: the facets query\'s groups in row order, then each column with two values or more', () => {
    const facetRows = [{ item: 'urn:a', group: 'Status', label: 'Deprecated' }, { item: 'urn:b', group: 'Kind', label: 'Class' }, { item: 'urn:c', group: 'Status', label: 'Draft' }];
    const config = { off: [], columns: { lang: { title: 'Language', varies: ['label'] }, script: { title: 'Script', varies: [] } } };
    expect(facetGroups(facetRows, [[{ lang: 'en' }, { lang: 'de' }, {}], [{ lang: 'en', script: 'Latn' }]], config)).toEqual([
      { title: 'Status', chips: ['Deprecated', 'Draft'] },
      { title: 'Kind', chips: ['Class'] },
      { title: 'Language', column: 'lang', chips: ['de', 'en'] },
    ]);
    expect(hiddenItems(facetRows, ['Deprecated', 'Class'], 'urn:b')).toEqual(new Set(['urn:a']));
    expect(effectiveChoice({ off: null, columns: {} }, { off: ['Deprecated'], columns: { lang: { title: 'L', varies: [], default: 'en' } } })).toEqual({ off: ['Deprecated'], columns: { lang: 'en' } });
    expect(effectiveChoice({ off: [], columns: { lang: 'de' } }, { off: ['Deprecated'], columns: { lang: { title: 'L', varies: [], default: 'en' } } })).toEqual({ off: [], columns: { lang: 'de' } });
  });

  it('the OWL view: one chip hides the same thing from the graph, the tree and the chips; "de" names things in German where the file does', async () => {
    const first = await runView(TTL);
    expect(first.faceted.groups).toEqual([
      { title: 'Status', chips: ['Deprecated'] },
      { title: 'Language', column: 'lang', chips: ['de', 'en'] },
    ]);
    expect([...first.faceted.hidden]).toEqual([`${NS}Old`]);
    expect(first.faceted.graph.nodes.map((n) => n.id)).not.toContain(`${NS}Old`);
    expect(first.faceted.chips!.map((r) => r.item)).not.toContain(`${NS}Old`);
    expect(first.faceted.chips).toEqual(first.chips.filter((r) => r.item !== `${NS}Old`));
    const name = (run: typeof first, id: string) => run.faceted.graph.nodes.find((n) => n.id === `${NS}${id}`)?.label;
    expect(['Energy', 'Current', 'Plain'].map((id) => name(first, id))).toEqual(['Energy', 'Current', 'Plain']);
    expect(first.faceted.labels[`${NS}Energy`]).toBe('Energy');

    const de = await runView(TTL, undefined, { off: [], columns: { lang: 'de' } });
    expect(['Energy', 'Current', 'Plain'].map((id) => name(de, id))).toEqual(['Energie', 'Current', 'Schlicht']);
    expect(de.faceted.labels[`${NS}Energy`]).toBe('Energie');
    expect(de.faceted.graph.nodes.map((n) => n.id)).toContain(`${NS}Old`);
    expect(de.facts(`${NS}Old`)).toMatchObject({ facets: [{ group: 'Status', label: 'Deprecated' }] });
  });

  it('the details rows: one language per value', async () => {
    const { details } = await runView(TTL);
    const rows = details(`${NS}Energy`);
    expect(rows.filter((r) => r.value).map((r) => [r.value, r.lang])).toEqual(expect.arrayContaining([['Energy', 'en'], ['Energie', 'de']]));
    expect(applyFacets(rows, new Set(), { lang: 'de' }, LANG).filter((r) => r.value).map((r) => r.value)).toEqual(['Energie']);
  });

  it('data flows one way: no query takes a parameter from the UI but $this; the core code names no facet', async () => {
    for (const view of everyView(await loadPresets())) for (const query of [view.draw, view.labels, view.tree, view.chips, view.facets, view.details, ...view.panels.map((p) => p.query), ...view.rules]) {
      const params = [...(query ?? '').replace(/#[^\n]*/g, '').matchAll(/\$(\w+)/g)].map((m) => m[1]);
      expect(params.filter((p) => p !== 'this')).toEqual([]);
    }
    const dir = new URL('.', import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.includes('.test') && !f.includes('.testing'))) {
      // Code only: comments may give examples.
      const code = readFileSync(new URL(file, dir), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
      expect([file, /deprecated/i.test(code) || /\blang\b|['"`]Language/.test(code)]).toEqual([file, false]);
    }
  });
});
