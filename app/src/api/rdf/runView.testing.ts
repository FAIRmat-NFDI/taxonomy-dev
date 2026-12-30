import { blankNode, defaultGraph, literal, namedNode, quad, Store } from 'oxigraph';
import { loadPresets } from '../presets';
import { chipRows } from './derive';
import { narrowedView } from './narrow';
import { compactWith, prefixesOf } from './names';
import { LINE_QUERY, modelFromRows, nodeFacts } from './lines';
import { parseTurtle } from './parser';
import { bindThis, type GraphPreset } from './presets';
import { toSparqlResult, type SelectRow } from './sparqlResult';
import { endChain, queryInChain, storeQuads } from './sparqlStore';

/** For tests: the store as the worker builds it (the RDF adaptor), and the model as the app loads it (engine.ts). */
export async function loadFile(text: string) {
  const store = new Store(storeQuads(await parseTurtle(text), { namedNode, blankNode, literal, quad }));
  const lineRows = toSparqlResult(store.query(LINE_QUERY) as ReturnType<Store['query']>, LINE_QUERY);
  return { store, model: modelFromRows(lineRows.kind === 'select' ? lineRows.table : [], text.split('\n').length) };
}

/**
 * For tests: a view (default: the default view) over a Turtle text as the worker runs it, with Oxigraph for node.
 * `choice.hiding`: the hides filters on (null = those on by default); `choice.lang`: the language picked;
 * `choice.technical`: technical names (the file's prefixes).
 */
export async function runView(text: string, view?: GraphPreset, choice: { hiding: string[] | null; lang: string | null; technical?: boolean } = { hiding: null, lang: null }) {
  const presets = await loadPresets();
  const preset = view ?? presets.base;
  const { store, model } = await loadFile(text);
  const run = (query: string) => toSparqlResult(queryInChain(store, query, 'test', { namedNode, defaultGraph, quad }) as ReturnType<Store['query']>, query);
  const triples = [...(preset.base?.rules ?? []), ...preset.rules].flatMap((rule) => {
    const r = run(rule);
    return r.kind === 'construct' ? r.triples : [];
  });
  const select = (query: string | undefined) => {
    const r = query ? run(query) : null;
    return r?.kind === 'select' ? r : { table: [] as SelectRow[] };
  };
  const draw = select(preset.draw);
  const hides = Object.fromEntries(preset.hides.map((h) => [h.id, select(h.query).table]));
  const drawn = Object.fromEntries(preset.panels.filter((p) => p.as === 'graph' && p.query).map((p) => [p.query!, select(p.query).table]));
  endChain(store, 'test', { namedNode });
  const fileRows = (query: string | undefined): SelectRow[] => {
    const r = query ? toSparqlResult(store.query(query) as ReturnType<Store['query']>, query) : null;
    return r?.kind === 'select' ? r.table : [];
  };
  const forThing = (query: string | undefined, iri: string): SelectRow[] => {
    const r = query ? toSparqlResult(store.query(bindThis(query, iri)) as ReturnType<Store['query']>, query) : null;
    return r?.kind === 'select' ? r.table : [];
  };
  const rows = draw.table;
  // As usePresetGraph / useNodeFacts: the rows narrowed (`narrowed`); `graph` with every thing drawn.
  const hiding = choice.hiding ?? preset.hides.filter((h) => h.default).map((h) => h.id);
  const technical = !!choice.technical;
  const narrowed = narrowedView(model, preset, { draw: rows, hides, drawn, own: [] }, { hiding, lang: choice.lang, technical }, technical ? compactWith(prefixesOf(text)) : undefined);
  const { full: graph, labels, kinds } = narrowed;
  const facts = (id: string) => nodeFacts(model, id, { graph, labels, kinds, marks: narrowed.marks });
  const ontologyRow = fileRows(preset.ontology)[0];
  const ontology = ontologyRow?.item ? { id: ontologyRow.item, label: ontologyRow.label ?? null } : null;
  return {
    model,
    triples,
    rows,
    graph,
    labels,
    facts,
    ontology,
    summary: fileRows(preset.summary),
    tree: narrowed.tree,
    /** Every chip, the hidden ones too (narrowed.chips: without them). */
    chips: chipRows(narrowed.tree, narrowed.full),
    hides,
    narrowed,
    details: (iri: string) => forThing(preset.details, iri),
    /** A panel's rows (by title; "Relations" = the first rows panel's) for one thing. */
    panel: (title: string, iri: string) => forThing(preset.panels.find((p) => p.title === title)?.query, iri),
    /** A graph panel's scope rows for a thing (its ?item: what the panel draws). */
    scope: (title: string, iri: string) => forThing(preset.panels.find((p) => p.title === title)?.scope, iri),
    /** A drawn panel's notes rows for a thing. */
    forPanelNotes: (title: string, iri: string) => forThing(preset.panels.find((p) => p.title === title)?.notes, iri),
    relations: (iri: string) => forThing(preset.panels.find((p) => p.as === 'rows')?.query, iri),
  };
}
