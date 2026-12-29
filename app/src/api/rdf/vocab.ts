/** Well-known vocabulary namespaces and the IRIs the app relies on. */
export const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  owl: 'http://www.w3.org/2002/07/owl#',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
  skos: 'http://www.w3.org/2004/02/skos/core#',
  dcterms: 'http://purl.org/dc/terms/',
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

export const OWL = {
  Ontology: `${NS.owl}Ontology`,
  Class: `${NS.owl}Class`,
  ObjectProperty: `${NS.owl}ObjectProperty`,
  DatatypeProperty: `${NS.owl}DatatypeProperty`,
  AnnotationProperty: `${NS.owl}AnnotationProperty`,
  NamedIndividual: `${NS.owl}NamedIndividual`,
  equivalentClass: `${NS.owl}equivalentClass`,
  disjointWith: `${NS.owl}disjointWith`,
  TransitiveProperty: `${NS.owl}TransitiveProperty`,
  SymmetricProperty: `${NS.owl}SymmetricProperty`,
  AsymmetricProperty: `${NS.owl}AsymmetricProperty`,
  ReflexiveProperty: `${NS.owl}ReflexiveProperty`,
  IrreflexiveProperty: `${NS.owl}IrreflexiveProperty`,
  InverseFunctionalProperty: `${NS.owl}InverseFunctionalProperty`,
  FunctionalProperty: `${NS.owl}FunctionalProperty`,
  AllDisjointClasses: `${NS.owl}AllDisjointClasses`,
  AllDisjointProperties: `${NS.owl}AllDisjointProperties`,
  AllDifferent: `${NS.owl}AllDifferent`,
  NegativePropertyAssertion: `${NS.owl}NegativePropertyAssertion`,
  Axiom: `${NS.owl}Axiom`,
  imports: `${NS.owl}imports`,
  versionIRI: `${NS.owl}versionIRI`,
  versionInfo: `${NS.owl}versionInfo`,
  deprecated: `${NS.owl}deprecated`,
  equivalentProperty: `${NS.owl}equivalentProperty`,
  inverseOf: `${NS.owl}inverseOf`,
  propertyDisjointWith: `${NS.owl}propertyDisjointWith`,
  sameAs: `${NS.owl}sameAs`,
  differentFrom: `${NS.owl}differentFrom`,
  onProperty: `${NS.owl}onProperty`,
  onProperties: `${NS.owl}onProperties`,
  someValuesFrom: `${NS.owl}someValuesFrom`,
  allValuesFrom: `${NS.owl}allValuesFrom`,
  hasValue: `${NS.owl}hasValue`,
  hasSelf: `${NS.owl}hasSelf`,
  cardinality: `${NS.owl}cardinality`,
  minCardinality: `${NS.owl}minCardinality`,
  maxCardinality: `${NS.owl}maxCardinality`,
  qualifiedCardinality: `${NS.owl}qualifiedCardinality`,
  minQualifiedCardinality: `${NS.owl}minQualifiedCardinality`,
  maxQualifiedCardinality: `${NS.owl}maxQualifiedCardinality`,
  onClass: `${NS.owl}onClass`,
  onDataRange: `${NS.owl}onDataRange`,
  unionOf: `${NS.owl}unionOf`,
  intersectionOf: `${NS.owl}intersectionOf`,
  complementOf: `${NS.owl}complementOf`,
  datatypeComplementOf: `${NS.owl}datatypeComplementOf`,
  oneOf: `${NS.owl}oneOf`,
  onDatatype: `${NS.owl}onDatatype`,
  withRestrictions: `${NS.owl}withRestrictions`,
  members: `${NS.owl}members`,
  distinctMembers: `${NS.owl}distinctMembers`,
  sourceIndividual: `${NS.owl}sourceIndividual`,
  assertionProperty: `${NS.owl}assertionProperty`,
  targetIndividual: `${NS.owl}targetIndividual`,
  targetValue: `${NS.owl}targetValue`,
  annotatedSource: `${NS.owl}annotatedSource`,
  annotatedProperty: `${NS.owl}annotatedProperty`,
  annotatedTarget: `${NS.owl}annotatedTarget`,
} as const;

export const XSD = {
  minInclusive: `${NS.xsd}minInclusive`,
  maxInclusive: `${NS.xsd}maxInclusive`,
  minExclusive: `${NS.xsd}minExclusive`,
  maxExclusive: `${NS.xsd}maxExclusive`,
  integer: `${NS.xsd}integer`,
  decimal: `${NS.xsd}decimal`,
  double: `${NS.xsd}double`,
  boolean: `${NS.xsd}boolean`,
  nonNegativeInteger: `${NS.xsd}nonNegativeInteger`,
} as const;

/** IRIs in these namespaces are vocabulary, never entities of the ontology itself. */
export const BUILTIN_NAMESPACES = [NS.rdf, NS.rdfs, NS.owl, NS.xsd] as const;

export const SKOS = {
  prefLabel: `${NS.skos}prefLabel`,
} as const;
