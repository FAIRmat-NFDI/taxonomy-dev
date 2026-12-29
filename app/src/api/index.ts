/**
 * api/ — the app's "model" layer: auth, GitHub REST, access policy, TTL parsing into plain RDF.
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
export { decideAccess, type AccessPolicy } from './access';
export { githubTarget } from './github/client';
export { parseTurtle } from './rdf/parser';
export { compactIri, isBlankId, ontologyModel, localName, nodeAtLine, nodeFacts, type NodeFacts, type ViewFacts } from './rdf/document';
export { modelFromTurtle } from './rdf/engine';
export { runSparql } from './rdf/sparql';
export { queryErrorMessage, toSparqlResult, withPrefixes, type SparqlResult, type GraphTriple, type SelectRow } from './rdf/sparqlResult';
export { isIri, type GraphPreset } from './rdf/presets';
export { EMPTY_STYLE, legendOverrides, withExtraStyle, type GraphStyle, type GraphStyleRule, type LegendOverrides } from './rdf/presetStyle';
export { graphFromTriples, graphRootFor, withoutDeprecated, type GraphLook, type GraphEdge, type GraphNode, type LinkKind, type NodeKind, type OntologyGraph } from './rdf/graph';
export { formatNodeTurtle, sourceSpans, highlightTurtle, type TurtleSegment, type TurtleTokenClass } from './rdf/turtle';
export * from './rdf/vocab';
export * from './errors';
export type * from './types';
