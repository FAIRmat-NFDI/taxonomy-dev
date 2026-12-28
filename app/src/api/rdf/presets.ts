import { Parser, type Quad } from 'n3';

/**
 * A graph preset: how the graph renders, as SPARQL 1.1 CONSTRUCT rules whose output triples (h r t) are the
 * links to draw. Written as a SHACL-AF node shape (W3C), so any SHACL tool can read it:
 *
 *   <#taxonomy> a sh:NodeShape ;
 *     dcterms:title "Taxonomy" ; dcterms:description "…" ;
 *     sh:deactivated false ;   # true: not in the default view (listed behind "+")
 *     dcterms:requires <base/owl.ttl#owl> ;   # adds to that base preset; without it, replaces the base
 *     sh:rule [ a sh:SPARQLRule ; sh:order 1 ; sh:construct """CONSTRUCT { … } WHERE { … }""" ] .
 */
export interface GraphPreset {
  id: string;
  title: string;
  description: string;
  /** In the default view (no sh:deactivated true); otherwise listed on demand. */
  shown: boolean;
  /** CONSTRUCT queries, in sh:order. */
  rules: string[];
  /** Ids of the presets it adds to (dcterms:requires); empty = it replaces the base. */
  requires: string[];
  /** The base preset it adds to, resolved by the loader (see presets.ts). */
  base?: GraphPreset;
}

const SH = 'http://www.w3.org/ns/shacl#';
const DCT = 'http://purl.org/dc/terms/';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

const localId = (iri: string) => iri.replace(/^.*[#/:]/, '');

/** The presets in one Turtle document (one per sh:NodeShape that has rules). Throws on invalid Turtle. */
export function parsePresets(turtle: string, baseIRI = 'preset:'): GraphPreset[] {
  const quads: Quad[] = new Parser({ baseIRI }).parse(turtle);
  const objects = (s: string, p: string) => quads.filter((q) => q.subject.value === s && q.predicate.value === p).map((q) => q.object);
  const shapes = quads.filter((q) => q.predicate.value === RDF_TYPE && q.object.value === `${SH}NodeShape`).map((q) => q.subject.value);
  return shapes.flatMap((shape) => {
    const rules = objects(shape, `${SH}rule`)
      .map((rule) => ({ query: objects(rule.value, `${SH}construct`)[0]?.value, order: Number(objects(rule.value, `${SH}order`)[0]?.value ?? 0) }))
      .filter((r): r is { query: string; order: number } => !!r.query)
      .sort((a, b) => a.order - b.order)
      .map((r) => r.query);
    if (!rules.length) return [];
    const id = localId(shape);
    return [
      {
        id,
        title: objects(shape, `${DCT}title`)[0]?.value ?? id,
        description: objects(shape, `${DCT}description`)[0]?.value ?? '',
        shown: objects(shape, `${SH}deactivated`)[0]?.value !== 'true',
        rules,
        requires: objects(shape, `${DCT}requires`).map((o) => localId(o.value)),
      },
    ];
  });
}
