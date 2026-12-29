import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadPresets, type PresetSet, selectView } from '../presets';
import { commonLanguage, languagesOf, marksOf, narrowRows } from './narrow';
import { runView } from './runView.testing';
import type { SelectRow } from './sparqlResult';

/** Every base, and each with every filter it takes switched on. */
const everyView = (set: PresetSet) => [...set.bases, ...set.bases.map((b) => selectView(set, b.id, set.filters.map((f) => f.id)).view).filter((v) => v.base)];

const NS = 'https://example.org/f#';
const PREFIXES = `@prefix : <${NS}> . @prefix owl: <http://www.w3.org/2002/07/owl#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .`;
const TTL = `${PREFIXES}
:Energy a owl:Class ; rdfs:label "Energy"@en , "Energie"@de .
:Current a owl:Class ; rdfs:label "Current"@en ; rdfs:subClassOf :Energy .
:Plain a owl:Class ; rdfs:label "Plain" , "Schlicht"@de .
:Old a owl:Class ; rdfs:label "Old"@en ; owl:deprecated true ; rdfs:subClassOf :Energy .`;

describe('narrowing: the UI picks among the rows SPARQL gave (no query runs again)', () => {
  it('narrowRows: a hidden thing\'s rows go (any column, or the columns named); one language per thing (same item / h r t)', () => {
    const rows: SelectRow[] = [
      { item: 'urn:a', label: 'A', lang: 'en' },
      { item: 'urn:a', label: 'Ä', lang: 'de' },
      { item: 'urn:b', label: 'B' },
      { item: 'urn:b', label: 'Be', lang: 'de' },
      { item: 'urn:c', label: 'C', lang: 'fr' },
      { item: 'urn:d', parent: 'urn:c', label: 'D' },
      { h: 'urn:a', r: 'urn:p', value: 'one', lang: 'en' },
      { h: 'urn:a', r: 'urn:p', value: 'eins', lang: 'de' },
      { h: 'urn:a', r: 'urn:p', value: 'two', lang: 'en' },
    ];
    const labels = (r: typeof rows) => r.map((x) => x.label ?? x.value);
    expect(labels(narrowRows(rows, new Set(), 'de'))).toEqual(['Ä', 'Be', 'C', 'D', 'eins']);
    // Not there: the rows without a language, else the first row's; every row in that language stays.
    expect(labels(narrowRows(rows, new Set(), 'en'))).toEqual(['A', 'B', 'C', 'D', 'one', 'two']);
    expect(labels(narrowRows(rows, new Set(), ''))).toEqual(['A', 'B', 'C', 'D', 'one', 'two']);
    // Rows without a language column are left alone.
    const plain = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'lang')));
    expect(narrowRows(plain, new Set(), 'de')).toEqual(plain);
    expect(labels(narrowRows(rows, new Set(['urn:c']), 'xx'))).toEqual(['A', 'B', 'one', 'two']);
    expect(labels(narrowRows(rows, new Set(['urn:c']), 'xx', ['item']))).toEqual(['A', 'B', 'D', 'one', 'two']);
  });

  it('languagesOf, commonLanguage (the default), marksOf', () => {
    expect(languagesOf([[{ lang: 'en' }, { lang: 'de' }, {}], [{ lang: 'en' }]])).toEqual(['de', 'en']);
    expect(commonLanguage([{ lang: 'de' }, { lang: 'en' }, { lang: 'en' }, {}])).toBe('en');
    expect(commonLanguage([{ lang: 'en' }, { lang: 'de' }])).toBe('de'); // a tie: alphabetical
    expect(commonLanguage([{}])).toBe('');
    expect(marksOf([{ item: 'urn:a', group: 'Status', label: 'Deprecated' }, { item: 'urn:b' }])).toEqual(new Map([['urn:a', [{ group: 'Status', label: 'Deprecated' }]]]));
  });

  it('the OWL view: Hide deprecated (on at first) hides the same thing from the graph, the tree and the chips; "de" names things in German where the file does', async () => {
    const first = await runView(TTL);
    expect([first.narrowed.languages, first.narrowed.lang]).toEqual([['de', 'en'], 'en']);
    expect([...first.narrowed.hidden]).toEqual([`${NS}Old`]);
    expect(first.narrowed.graph.nodes.map((n) => n.id)).not.toContain(`${NS}Old`);
    expect(first.narrowed.chips!.map((r) => r.item)).not.toContain(`${NS}Old`);
    expect(first.narrowed.chips).toEqual(first.chips.filter((r) => r.item !== `${NS}Old`));
    expect([...first.narrowed.struck]).toEqual([`${NS}Old`]);
    const name = (run: typeof first, id: string) => run.narrowed.graph.nodes.find((n) => n.id === `${NS}${id}`)?.label;
    expect(['Energy', 'Current', 'Plain'].map((id) => name(first, id))).toEqual(['Energy', 'Current', 'Plain']);
    expect(first.narrowed.labels[`${NS}Energy`]).toBe('Energy');

    const de = await runView(TTL, undefined, { hiding: [], lang: 'de' });
    expect(['Energy', 'Current', 'Plain'].map((id) => name(de, id))).toEqual(['Energie', 'Current', 'Schlicht']);
    expect(de.narrowed.labels[`${NS}Energy`]).toBe('Energie');
    expect(de.narrowed.graph.nodes.map((n) => n.id)).toContain(`${NS}Old`);
    expect(de.facts(`${NS}Old`)).toMatchObject({ marks: [{ group: 'Status', label: 'Deprecated' }] });
    // A language the data does not have: the most common one.
    expect((await runView(TTL, undefined, { hiding: [], lang: 'fr' })).narrowed.lang).toBe('en');
  });

  it('the details rows: one language per value', async () => {
    const { details } = await runView(TTL);
    const rows = details(`${NS}Energy`);
    expect(rows.filter((r) => r.value).map((r) => [r.value, r.lang])).toEqual(expect.arrayContaining([['Energy', 'en'], ['Energie', 'de']]));
    expect(narrowRows(rows, new Set(), 'de').filter((r) => r.value).map((r) => r.value)).toEqual(['Energie']);
  });

  it('data flows one way: no query takes a parameter from the UI but $this; the core code names no filter', async () => {
    for (const view of everyView(await loadPresets())) for (const query of [view.draw, view.labels, view.tree, view.chips, view.details, ...view.hides.map((h) => h.query), ...view.panels.map((p) => p.query), ...view.rules]) {
      const params = [...(query ?? '').replace(/#[^\n]*/g, '').matchAll(/\$(\w+)/g)].map((m) => m[1]);
      expect(params.filter((p) => p !== 'this')).toEqual([]);
    }
    const dir = new URL('.', import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.includes('.test') && !f.includes('.testing'))) {
      // Code only: comments may give examples. The ?lang column is the one convention (narrow.ts).
      const code = readFileSync(new URL(file, dir), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
      expect([file, /deprecated/i.test(code) || /['"`]Language/.test(code) || (file !== 'narrow.ts' && /['"`]lang['"`]/.test(code))]).toEqual([file, false]);
    }
  });
});
