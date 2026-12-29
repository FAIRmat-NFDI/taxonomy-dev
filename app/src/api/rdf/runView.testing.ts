import { blankNode, defaultGraph, literal, namedNode, quad, Store } from 'oxigraph';
import { loadPresets } from '../presets';
import { DEFAULT_MAP, graphFromRows } from './graph';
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
export async function runView(text: string, view?: GraphPreset) {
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
  const deprecated = new Set(select(preset.deprecated).table.map((r) => r.item!));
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
  const graph = graphFromRows(model, rows, preset.map ?? DEFAULT_MAP, deprecated);
  // As usePresetGraph / useNodeFacts: what the labels query calls things, and the facts about a node.
  const labels: Record<string, string> = {};
  const kinds: Record<string, string> = {};
  for (const r of names) {
    if (r.item && r.label) labels[r.item] ??= r.label;
    if (r.item && r.kind) kinds[r.item] ??= r.kind;
  }
  const facts = (id: string) => nodeFacts(model, id, { graph, labels, kinds });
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
    details: (iri: string) => forThing(preset.details, iri),
    relations: (iri: string) => forThing(preset.relations, iri),
  };
}
