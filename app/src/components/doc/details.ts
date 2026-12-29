import { compactIri, isIri, type GraphTriple, type NodeValue, type OntologyModel } from '@/api';

const LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

export interface DetailGroup {
  predicate: string;
  /** The predicate's rdfs:label in the query's output, else its CURIE. */
  label: string;
  values: NodeValue[];
}

/**
 * The details query's output for one thing as Overview rows: its triples grouped by predicate, in output order
 * (the query's ORDER BY). A blank-node value is the model's expression of that id.
 */
export function detailGroups(model: OntologyModel, id: string, triples: GraphTriple[]): DetailGroup[] {
  const names = new Map(triples.filter((t) => t.predicate === LABEL && t.literal && t.subject !== id).map((t) => [t.subject, t.object]));
  const groups = new Map<string, DetailGroup>();
  for (const t of triples) {
    if (t.subject !== id) continue;
    const value: NodeValue = t.literal
      ? { type: 'literal', value: t.object, ...(t.language ? { language: t.language } : {}) }
      : isIri(t.object)
        ? { type: 'iri', iri: t.object }
        : { type: 'expression', id: t.object };
    const group = groups.get(t.predicate);
    if (group) group.values.push(value);
    else groups.set(t.predicate, { predicate: t.predicate, label: names.get(t.predicate) ?? compactIri(t.predicate, model.prefixes), values: [value] });
  }
  return [...groups.values()];
}
