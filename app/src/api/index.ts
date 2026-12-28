/**
 * api/ — the app's "model" layer: auth, GitHub REST, access policy, TTL parsing and materialization.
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
export { materialize, compactIri } from './rdf/materialize';
export { materializeTurtle } from './rdf/engine';
export { runSparql } from './rdf/sparql';
export { queryErrorMessage, toSparqlResult, withPrefixes, type SparqlResult, type GraphTriple } from './rdf/sparqlResult';
export { parsePresets, type GraphPreset } from './rdf/presets';
export { EMPTY_STYLE, withExtraStyle, type GraphStyle, type GraphStyleRule, type LegendOverrides } from './rdf/presetStyle';
export { buildOntologyGraph, graphFromTriples, graphRootFor, withoutDeprecated, type EdgeRelation, type GraphEdge, type GraphNode, type GraphNodeKind, type LinkKind, type NodeKind, type OntologyGraph, type ProfiledView } from './rdf/graph';
export type { Profile, ProfileData } from './rdf/profile';
export { annotationsOf, type AnnotationGroup } from './rdf/annotations';
export { axiomsFor, renderAxiom, INCOMING_LIMIT, type Axiom, type NodeAxiom, type Notation, type Token } from './rdf/axioms';
export { formatNodeTurtle, sourceSpans, highlightTurtle, type TurtleSegment, type TurtleTokenClass } from './rdf/turtle';
export * from './rdf/vocab';
export * from './errors';
export type * from './types';
