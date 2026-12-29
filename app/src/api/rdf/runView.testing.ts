import { blankNode, defaultGraph, literal, namedNode, quad, Store } from 'oxigraph';
import { loadPresets } from '../presets';
import { effectiveChoice, facetedView } from './facets';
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

/** For tests: a view (default: the default view) over a Turtle text as the worker runs it, with Oxigraph for node. */
export async function runView(text: string, view?: GraphPreset, choice: { off: string[] | null; columns: Record<string, string> } = { off: null, columns: {} }) {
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
  const names = select(preset.labels).table;
  const tree = select(preset.tree).table;
  const chips = select(preset.chips).table;
  const facets = select(preset.facets).table;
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
  // As usePresetGraph / useNodeFacts: the facets applied (`faceted`); `graph` with every thing drawn.
  const faceted = facetedView(model, preset, { draw: rows, names, tree, chips, facets, own: [] }, effectiveChoice(choice, preset.facetConfig));
  const { full: graph, labels, kinds } = faceted;
  const facts = (id: string) => nodeFacts(model, id, { graph, labels, kinds, facets: faceted.marks });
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
    tree,
    chips,
    facets,
    faceted,
    details: (iri: string) => forThing(preset.details, iri),
    /** A panel's rows (by title; "Relations" = the first rows panel's) for one thing. */
    panel: (title: string, iri: string) => forThing(preset.panels.find((p) => p.title === title)?.query, iri),
    relations: (iri: string) => forThing(preset.panels.find((p) => p.as === 'rows')?.query, iri),
  };
}
