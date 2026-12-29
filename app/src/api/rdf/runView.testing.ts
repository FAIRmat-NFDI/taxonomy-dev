import { blankNode, defaultGraph, literal, namedNode, quad, Store } from 'oxigraph';
import { loadPresets } from '../presets';
import { nodeFacts, ontologyModel } from './document';
import { graphFromRows, hrtRows, type HrtRow } from './graph';
import { parseTurtle } from './parser';
import { bindThis, type GraphPreset } from './presets';
import { toSparqlResult, type SelectRow } from './sparqlResult';
import { endChain, queryInChain, storeQuads } from './sparqlStore';

/** For tests: a view (default: the default view) over a Turtle text as the worker runs it, with Oxigraph for node. */
export async function runView(text: string, view?: GraphPreset) {
  const presets = await loadPresets();
  const preset = view ?? presets.base;
  const parsed = await parseTurtle(text);
  const model = ontologyModel(parsed);
  const store = new Store(storeQuads(parsed.triples, { namedNode, blankNode, literal, quad }));
  const run = (query: string) => toSparqlResult(queryInChain(store, query, 'test', { namedNode, defaultGraph, quad }) as ReturnType<Store['query']>, query);
  const triples = [...(preset.base?.rules ?? []), ...preset.rules].flatMap((rule) => {
    const r = run(rule);
    return r.kind === 'construct' ? r.triples : [];
  });
  const select = (query: string | undefined) => {
    const r = query ? run(query) : null;
    return r?.kind === 'select' ? r : { table: [] as SelectRow[], literals: [] };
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
  const forThing = (query: string | undefined, iri: string): HrtRow[] => {
    const r = query ? toSparqlResult(store.query(bindThis(query, iri)) as ReturnType<Store['query']>, query) : null;
    return r?.kind === 'select' ? hrtRows(r.table, r.literals) : [];
  };
  const rows = hrtRows(draw.table, draw.literals);
  const graph = graphFromRows(model, rows, deprecated);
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
