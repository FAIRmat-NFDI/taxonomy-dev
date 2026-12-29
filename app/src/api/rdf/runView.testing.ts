import { blankNode, defaultGraph, literal, namedNode, quad, Store } from 'oxigraph';
import { loadPresets } from '../presets';
import { nodeFacts } from './document';
import { graphFromTriples } from './graph';
import { ontologyModel } from './document';
import { parseTurtle } from './parser';
import { bindThis, type GraphPreset } from './presets';
import { toSparqlResult, type GraphTriple, type SelectRow } from './sparqlResult';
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
  const rows = (query: string | undefined): SelectRow[] => {
    const r = query ? run(query) : null;
    return r?.kind === 'select' ? r.table : [];
  };
  const tree = rows(preset.tree);
  const fileRows = (query: string | undefined): SelectRow[] => {
    const r = query ? toSparqlResult(store.query(query) as ReturnType<Store['query']>, query) : null;
    return r?.kind === 'select' ? r.table : [];
  };
  const chips = rows(preset.chips);
  const deprecated = new Set(rows(preset.deprecated).map((r) => r.item!));
  endChain(store, 'test', { namedNode });
  const construct = (query: string | undefined, iri: string): GraphTriple[] => {
    const r = query ? toSparqlResult(store.query(bindThis(query, iri)) as ReturnType<Store['query']>, query) : null;
    return r?.kind === 'construct' ? r.triples : [];
  };
  const details = (iri: string) => construct(preset.details, iri);
  // As runRelations: the query's triples, and the blank-node triples of the thing's DESCRIBE.
  const relations = (iri: string) => ({ triples: construct(preset.relations, iri), closure: construct('DESCRIBE $this', iri).filter((t) => t.subject !== iri) });
  const graph = graphFromTriples(model, triples, { names: presets.names, hierarchy: presets.hierarchy }, deprecated);
  // As usePresetGraph / useNodeFacts: every name the queries gave, and the facts about a node.
  const labels: Record<string, string> = {};
  for (const t of triples) if (t.predicate === 'http://www.w3.org/2000/01/rdf-schema#label' && t.literal) labels[t.subject] ??= t.object;
  const viewFacts = { graph, labels, names: presets.names };
  const facts = (id: string) => nodeFacts(model, id, viewFacts);
  const ontologyRow = fileRows(preset.ontology)[0];
  const ontology = ontologyRow?.item ? { id: ontologyRow.item, label: ontologyRow.label ?? null } : null;
  return { model, names: presets.names, graph, labels, facts, ontology, summary: fileRows(preset.summary), tree, chips, details, relations };
}
