import type { Triple } from '../types';
import type { GraphTriple } from './sparqlResult';

/**
 * The profile: what each thing in the graph is. Written as standard SHACL shapes in the base file
 * (graph-presets/base.jsonld), next to the base view:
 *
 *   node kinds  { "@id": "#concept", "@type": "sh:NodeShape", "sh:name": "Concept", "sh:order": 1,
 *                 "sh:targetClass": "skos:Concept" }              (also sh:targetSubjectsOf / ObjectsOf / Node)
 *   link kinds  { "@id": "#broader", "@type": "sh:PropertyShape", "sh:name": "Broader", "sh:path": "skos:broader" }
 *
 * A node shape is a kind when it has a target and no sh:rule (shapes with rules are views). A thing gets the
 * first kind it matches, in sh:order; sh:targetClass also matches instances of subclasses (rdfs:subClassOf*),
 * as SHACL specifies. Names: skos:prefLabel, else rdfs:label (English or no language), else the IRI's end.
 * Deprecated: owl:deprecated true. Without kind shapes the app's OWL 2 code decides (the built-in profile).
 */
export interface ProfileKind {
  id: string;
  name: string;
  order: number;
  targetClass: string[];
  targetSubjectsOf: string[];
  targetObjectsOf: string[];
  targetNode: string[];
}

export interface ProfileRelation {
  id: string;
  name: string;
  order: number;
  path: string;
}

export interface Profile {
  kinds: ProfileKind[];
  relations: ProfileRelation[];
}

/** What the profile says about the things in one file version (plain data, from the SPARQL worker). */
export interface ProfileData {
  /** Thing (IRI or blank-node id) → kind id. */
  kindOf: Record<string, string>;
  labelOf: Record<string, string>;
  deprecated: string[];
  /** IRIs that are subjects in the file (the rest are drawn as "not defined in this file"). */
  defined: string[];
}

const SH = 'http://www.w3.org/ns/shacl#';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const localId = (iri: string) => iri.replace(/^.*[#/:]/, '');

/** The profile in a base file's triples, or null when it has no kind shapes. */
export function parseProfile(triples: Triple[]): Profile | null {
  const objects = (s: string, p: string) => triples.filter((t) => t.subject.value === s && t.predicate.value === `${SH}${p}`).map((t) => t.object.value);
  const typed = (type: string) => [...new Set(triples.filter((t) => t.predicate.value === RDF_TYPE && t.object.value === `${SH}${type}`).map((t) => t.subject.value))];
  const order = (s: string) => Number(objects(s, 'order')[0] ?? Infinity);
  const byOrder = <T extends { order: number }>(items: T[]) => items.map((item, i) => ({ item, i })).sort((a, b) => a.item.order - b.item.order || a.i - b.i).map(({ item }) => item);

  const kinds = byOrder(
    typed('NodeShape')
      .filter((s) => !objects(s, 'rule').length)
      .map((s) => ({
        id: localId(s),
        name: objects(s, 'name')[0] ?? localId(s),
        order: order(s),
        targetClass: objects(s, 'targetClass'),
        targetSubjectsOf: objects(s, 'targetSubjectsOf'),
        targetObjectsOf: objects(s, 'targetObjectsOf'),
        targetNode: objects(s, 'targetNode'),
      }))
      .filter((k) => k.targetClass.length + k.targetSubjectsOf.length + k.targetObjectsOf.length + k.targetNode.length > 0),
  );
  if (!kinds.length) return null;
  const relations = byOrder(
    typed('PropertyShape').flatMap((s) => {
      const path = triples.find((t) => t.subject.value === s && t.predicate.value === `${SH}path` && t.object.termType === 'NamedNode')?.object.value;
      return path ? [{ id: localId(s), name: objects(s, 'name')[0] ?? localId(s), order: order(s), path }] : [];
    }),
  );
  return { kinds, relations };
}

/** Internal annotation predicates (only in the profile queries' results, never in files). */
export const ANNOTATION = { kind: 'urn:fairtaxonomy:kind', label: 'urn:fairtaxonomy:label', deprecated: 'urn:fairtaxonomy:deprecated', defined: 'urn:fairtaxonomy:defined' } as const;

const iri = (value: string) => {
  if (/[<>"{}|\\^`\s]/.test(value)) throw new Error(`Not an IRI in the profile: ${value}`);
  return `<${value}>`;
};

/** SPARQL CONSTRUCT that annotates every thing one kind's targets match (SHACL target semantics). */
export function kindQuery(kind: ProfileKind): string {
  const parts = [
    ...kind.targetClass.map((c) => `{ ?x <${RDF_TYPE}>/<http://www.w3.org/2000/01/rdf-schema#subClassOf>* ${iri(c)} }`),
    ...kind.targetSubjectsOf.map((p) => `{ ?x ${iri(p)} ?any }`),
    ...kind.targetObjectsOf.map((p) => `{ ?any ${iri(p)} ?x }`),
    ...(kind.targetNode.length ? [`{ VALUES ?x { ${kind.targetNode.map(iri).join(' ')} } }`] : []),
  ];
  return `CONSTRUCT { ?x <${ANNOTATION.kind}> ${JSON.stringify(kind.id)} } WHERE { ${parts.join(' UNION ')} FILTER(!isLiteral(?x)) }`;
}

const LABELS = '(<http://www.w3.org/2004/02/skos/core#prefLabel> 1) (<http://www.w3.org/2000/01/rdf-schema#label> 2)';
const READABLE = (v: string) => `isLiteral(${v}) && (LANG(${v}) = "" || LANGMATCHES(LANG(${v}), "en"))`;

/** Names (skos:prefLabel before rdfs:label), whether deprecated, and what the file defines. */
export const PROFILE_QUERIES = {
  labels: `CONSTRUCT { ?x <${ANNOTATION.label}> ?l } WHERE {
  VALUES (?p ?rank) { ${LABELS} } ?x ?p ?l . FILTER(${READABLE('?l')})
  FILTER NOT EXISTS { VALUES (?p2 ?rank2) { ${LABELS} } ?x ?p2 ?l2 . FILTER(${READABLE('?l2')} && ?rank2 < ?rank) }
}`,
  deprecated: `CONSTRUCT { ?x <${ANNOTATION.deprecated}> true } WHERE { ?x <http://www.w3.org/2002/07/owl#deprecated> ?d . FILTER(STR(?d) = "true") }`,
  defined: `CONSTRUCT { ?x <${ANNOTATION.defined}> true } WHERE { ?x ?p ?o . FILTER(isIRI(?x)) }`,
};

/** Runs the profile's queries (CONSTRUCT, over one file version) and collects what they say. */
export async function profileData(profile: Profile, run: (query: string) => Promise<GraphTriple[]>): Promise<ProfileData> {
  const data: ProfileData = { kindOf: {}, labelOf: {}, deprecated: [], defined: [] };
  // The first kind (in sh:order) a thing matches wins.
  for (const kind of profile.kinds) for (const t of await run(kindQuery(kind))) data.kindOf[t.subject] ??= t.object;
  for (const t of await run(PROFILE_QUERIES.labels)) data.labelOf[t.subject] ??= t.object;
  data.deprecated = (await run(PROFILE_QUERIES.deprecated)).map((t) => t.subject);
  data.defined = (await run(PROFILE_QUERIES.defined)).map((t) => t.subject);
  return data;
}
