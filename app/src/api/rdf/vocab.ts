/** Well-known vocabulary namespaces and the IRIs the app relies on. */
export const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  owl: 'http://www.w3.org/2002/07/owl#',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
} as const;

export const RDF = {
  type: `${NS.rdf}type`,
  first: `${NS.rdf}first`,
  rest: `${NS.rdf}rest`,
  nil: `${NS.rdf}nil`,
  // RDF reification: a graph preset describes a labelled link as an rdf:Statement
  Statement: `${NS.rdf}Statement`,
  subject: `${NS.rdf}subject`,
  predicate: `${NS.rdf}predicate`,
  object: `${NS.rdf}object`,
} as const;

export const RDFS = {
  Class: `${NS.rdfs}Class`,
  Datatype: `${NS.rdfs}Datatype`,
  label: `${NS.rdfs}label`,
  subClassOf: `${NS.rdfs}subClassOf`,
  subPropertyOf: `${NS.rdfs}subPropertyOf`,
} as const;

export const BUILTIN_NAMESPACES = [NS.rdf, NS.rdfs, NS.owl, NS.xsd] as const;
