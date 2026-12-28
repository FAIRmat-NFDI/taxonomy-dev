import type { Triple } from '../types';

/**
 * A graph preset: how the graph renders, as SPARQL 1.1 CONSTRUCT rules whose output triples (h r t) are the
 * links to draw. Written as a SHACL-AF node shape (W3C), in JSON-LD (or any RDF syntax the adaptor reads):
 *
 *   { "@id": "#nomad", "@type": "sh:NodeShape",
 *     "dcterms:title": "NOMAD", "dcterms:description": "…",
 *     "sh:deactivated": false,                 // true: not in the default view (listed behind "+")
 *     "dcterms:requires": "base.jsonld#owl",   // adds to that base; without it, replaces the base
 *     "sh:rule": [{ "@type": "sh:SPARQLRule", "sh:order": 1, "sh:prefixes": "#prefixes",
 *                   "sh:construct": "CONSTRUCT { … } WHERE { … }" }] }
 *
 * `sh:prefixes` names a node whose `sh:declare` entries (sh:prefix, sh:namespace) become the rule's PREFIX lines.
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

/** Limits for preset files and rules (they can come from any ontology repository). */
export const MAX_PRESET_FILE = 256 * 1024;
export const MAX_PRESET_TRIPLES = 100_000;
export const RULE_TIMEOUT_MS = 20_000;

/**
 * Why a rule may not run (null = fine). SERVICE (federated query) is refused so a rule never reaches the
 * network. The word is refused anywhere in the text (also in comments or strings): strict, but it cannot be
 * hidden. The query kind is checked again on the result (see runPresetRules).
 */
export function checkRule(query: string): string | null {
  if (/\bSERVICE\b/i.test(query)) return 'SERVICE (federated queries) is not allowed, also not in comments or strings.';
  if (!/\bCONSTRUCT\b/i.test(query)) return 'only CONSTRUCT queries can draw a graph.';
  return null;
}

const SH = 'http://www.w3.org/ns/shacl#';
const DCT = 'http://purl.org/dc/terms/';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

const localId = (iri: string) => iri.replace(/^.*[#/:]/, '');

/** Base IRI for preset files: `#owl` and `base.jsonld#owl` both end in the id "owl". */
export const PRESET_BASE_IRI = 'preset:';

/** The presets in one preset file's triples, whatever its syntax (one per sh:NodeShape that has rules). */
export function parsePresets(quads: Triple[]): GraphPreset[] {
  const objects = (s: string, p: string) => quads.filter((q) => q.subject.value === s && q.predicate.value === p).map((q) => q.object);
  // SHACL-AF prefix declarations: sh:prefixes → node with sh:declare [ sh:prefix "p" ; sh:namespace "…" ].
  const withDeclaredPrefixes = (rule: string) => {
    const query = objects(rule, `${SH}construct`)[0]?.value;
    if (!query) return undefined;
    const head = objects(rule, `${SH}prefixes`)
      .flatMap((p) => objects(p.value, `${SH}declare`))
      .flatMap((d) => {
        const prefix = objects(d.value, `${SH}prefix`)[0]?.value;
        const namespace = objects(d.value, `${SH}namespace`)[0]?.value;
        return prefix !== undefined && /^[A-Za-z][\w-]*$|^$/.test(prefix) && namespace && !/[<>\s]/.test(namespace) ? [`PREFIX ${prefix}: <${namespace}>`] : [];
      });
    return head.length ? `${head.join('\n')}\n${query}` : query;
  };
  // RDF has no triple order, so chips follow sh:order on the shape (then the order in the file).
  const order = (s: string) => Number(objects(s, `${SH}order`)[0]?.value ?? Infinity);
  const shapes = [...new Set(quads.filter((q) => q.predicate.value === RDF_TYPE && q.object.value === `${SH}NodeShape`).map((q) => q.subject.value))]
    .map((s, i) => ({ s, i }))
    .sort((a, b) => order(a.s) - order(b.s) || a.i - b.i)
    .map(({ s }) => s);
  return shapes.flatMap((shape) => {
    const rules = objects(shape, `${SH}rule`)
      .map((rule) => ({ query: withDeclaredPrefixes(rule.value), order: Number(objects(rule.value, `${SH}order`)[0]?.value ?? 0) }))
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
