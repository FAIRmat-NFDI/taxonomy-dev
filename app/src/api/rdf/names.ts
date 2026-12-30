import type { SelectRow } from './sparqlResult';

/**
 * Technical names (the Filters dialog's "Names: Technical"): every name the queries give (?label, and ?name) is shown
 * as the IRI it names, written with the file's own prefixes (skos:prefLabel, owl:Class, rep:HasSignal). No prefix table
 * in the app: the prefixes are the file's @prefix / PREFIX declarations.
 */
export type Compact = (iri: string) => string | null;

/** A declaration at a line's start or after another statement's "." (several may share a line). */
const DECLARATION = /(?:^|\.)\s*(?:@prefix|PREFIX)\s+([A-Za-z][\w.-]*)?:\s*<([^>\s]*)>/gim;

/** The file's prefixes, as [prefix, namespace] in file order (a later declaration of a prefix wins). */
export function prefixesOf(text: string): Array<[string, string]> {
  const out = new Map<string, string>();
  for (const [, prefix = '', ns] of text.matchAll(DECLARATION)) if (ns) out.set(prefix, ns);
  return [...out];
}

/** An IRI written with the longest namespace among the prefixes ("owl:Class"), else null (no prefix fits). */
export function compactWith(prefixes: ReadonlyArray<[string, string]>): Compact {
  const byLength = [...prefixes].sort(([, a], [, b]) => b.length - a.length);
  return (iri) => {
    const hit = byLength.find(([, ns]) => iri.startsWith(ns) && iri.length > ns.length);
    return hit ? `${hit[0]}:${iri.slice(hit[1].length)}` : null;
  };
}

/** The IRI a row's name is about: the link or property (?r), else the listed thing (?item), else the node (?h). */
const namedBy = (row: SelectRow) => row.r ?? row.item ?? row.h;

/**
 * The rows with technical names: a non-empty ?label (and ?name) becomes the short IRI of what it names. Names of
 * unnamed things (blank nodes, a restriction's "exists") and IRIs no prefix fits keep their label.
 */
export function technicalRows(rows: SelectRow[], compact: Compact): SelectRow[] {
  return rows.map((row) => {
    const iri = namedBy(row);
    const short = iri ? compact(iri) : null;
    if (!short) return row;
    const out = { ...row };
    if (out.label) out.label = short;
    if (out.name) out.name = short;
    return out;
  });
}
