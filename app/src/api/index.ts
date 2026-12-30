/**
 * api/ — the app's "model" layer: auth, GitHub REST, access policy, the RDF adaptor (Turtle → SPARQL store) and its rows.
 * Plain TypeScript (no React), plain fetch (no SDKs).
 */
export * as authApi from './auth';
export * as repositoryApi from './github/repository';
export * as issuesApi from './github/issues';
export * as ontologyApi from './ontology';
export * as vocabApi from './vocab';
export * as presetsApi from './presets';
export type { VocabStatus } from './vocab';
export type { LoadedSource, OntologyLoadResult } from './ontology';
export { fileVersion } from './ontology';
export { decideAccess, type AccessPolicy } from './access';
export { githubTarget } from './github/client';
export { incomingOf, isBlankId, isWritten, linesOf, linkSpans, nodeAtLine, nodeFacts, sourceSpans, spansOf, type FileTriple, type NodeFacts, type ViewFacts } from './rdf/lines';
export { modelFromTurtle } from './rdf/engine';
export { runSparql } from './rdf/sparql';
export { toSparqlResult, type SparqlResult, type GraphTriple, type SelectRow } from './rdf/sparqlResult';
export { isIri, type GraphPreset, type PresetFilter, type PanelLabels, type PanelLayout, type PanelRenderer, type ViewPanel } from './rdf/presets';
export { EMPTY_STYLE, legendOverrides, withExtraStyle, type GraphStyle, type GraphStyleRule, type LegendOverrides } from './rdf/presetStyle';
export { DEFAULT_MAP, drawnBy, graphFromRows, graphRootFor, withoutItems, type ColumnMap, type GraphEdge, type GraphNode, type LinkKind, type NodeKind, type OntologyGraph } from './rdf/graph';
export { commonLanguage, itemsOf, languagesOf, marksOf, narrowedView, narrowRows, type NarrowChoice } from './rdf/narrow';
export { compactWith, prefixesOf, technicalRows, type Compact } from './rdf/names';
export * from './errors';
export type * from './types';
