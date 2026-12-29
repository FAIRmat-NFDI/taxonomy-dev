import { isBlankId, type NodeFacts } from '@/api';

/**
 * Where a node shown on /vocab comes from:
 *   own        a term of this vocabulary (or the ontology itself) — has its own /vocab/<name> URL
 *   external   an IRI of another vocabulary (e.g. qudt:Temperature) — its description lives at that IRI
 *   anonymous  a node without an IRI (blank node) — nothing on the web to open. `owner`: the named thing it is
 *              written in (none for an axiom about several things, e.g. owl:AllDisjointClasses).
 */
export type NodeOrigin =
  | { kind: 'own' }
  | { kind: 'external'; iri: string; label: string }
  | { kind: 'anonymous'; text: string; isAxiom: boolean; owner: string | null };

export function nodeOrigin(id: string, vocabBase: string, ontologyId: string | null, facts: (id: string) => NodeFacts | null): NodeOrigin {
  if ((vocabBase && id.startsWith(vocabBase)) || (ontologyId && id.startsWith(ontologyId))) return { kind: 'own' };
  const node = facts(id);
  if (isBlankId(id)) {
    // Up through anonymous nodes to the first named thing that points at it.
    const seen = new Set([id]);
    let owner: string | null = null;
    for (let level = [id]; level.length && !owner; ) {
      const next = level.flatMap((n) => facts(n)?.incoming ?? []).filter((n) => !seen.has(n) && !!seen.add(n));
      owner = next.find((n) => !isBlankId(n)) ?? null;
      level = next;
    }
    return { kind: 'anonymous', text: node?.label ?? id, isAxiom: !owner, owner };
  }
  return { kind: 'external', iri: id, label: node?.label || id };
}

/** Only http(s) IRIs can be opened in a browser (urn:, mailto: … cannot). */
export const isWebIri = (iri: string) => /^https?:\/\//i.test(iri);
