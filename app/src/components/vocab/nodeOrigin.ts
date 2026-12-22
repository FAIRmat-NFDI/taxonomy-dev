import type { OntologyModel } from '@/api';

/**
 * Where a node shown on /vocab comes from:
 *   own        a term of this vocabulary (or the ontology itself) — has its own /vocab/<name> URL
 *   external   an IRI of another vocabulary (e.g. qudt:Temperature) — its description lives at that IRI
 *   anonymous  a class expression or axiom without an IRI (blank node) — nothing on the web to open
 */
export type NodeOrigin =
  | { kind: 'own' }
  | { kind: 'external'; iri: string; label: string }
  | { kind: 'anonymous'; text: string; isAxiom: boolean; owner: string | null };

export function nodeOrigin(model: OntologyModel, id: string, vocabBase: string): NodeOrigin {
  const header = model.header?.iri;
  if ((vocabBase && id.startsWith(vocabBase)) || (header && id.startsWith(header))) return { kind: 'own' };
  const expression = model.expressions[id];
  if (expression) return { kind: 'anonymous', text: expression.text, isAxiom: false, owner: expression.owners[0] ?? null };
  const axiom = model.axioms[id];
  if (axiom) return { kind: 'anonymous', text: axiom.text, isAxiom: true, owner: null };
  const entity = model.entities[id];
  return { kind: 'external', iri: id, label: entity?.label || entity?.curie || id };
}

/** Only http(s) IRIs can be opened in a browser (urn:, mailto: … cannot). */
export const isWebIri = (iri: string) => /^https?:\/\//i.test(iri);
