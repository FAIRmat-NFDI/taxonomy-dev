/** The RDF and RDFS terms the core reads (triples, labels, lists, statements). */
export const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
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

