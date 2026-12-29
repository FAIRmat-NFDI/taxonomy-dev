import { compactIri, isIri, type GraphTriple, type NodeValue, type OntologyModel } from '@/api';

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';

/** One value of a row: a plain value (IRI or literal), an anonymous thing with its own rows, or an RDF list. */
export type RelationValue =
  | { kind: 'value'; value: NodeValue; line?: number }
  | { kind: 'blank'; id: string; rows: RelationRow[]; line?: number }
  | { kind: 'list'; items: RelationValue[]; line?: number };

export interface RelationRow {
  predicate: string;
  /** views/*.json name (by CURIE or IRI), else the CURIE; "← …" for links that point to the thing. */
  label: string;
  incoming?: true;
  values: RelationValue[];
}

/** Statement value → the text a triple has for it (to find a value's source line). */
const termOf = (v: NodeValue): string | null => (v.type === 'iri' ? v.iri : v.type === 'literal' ? v.value : v.type === 'expression' ? v.id : null);

/**
 * The relations query's output for one thing as nested rows (h r t): its own triples by predicate, then the
 * triples pointing to it by predicate; an anonymous value opens with its triples from `closure` (an RDF list
 * as its items). Rows in views/*.json "names" order, then in output order.
 */
export function relationRows(model: OntologyModel, id: string, triples: GraphTriple[], closure: GraphTriple[], names: Record<string, string>): RelationRow[] {
  const bySubject = new Map<string, GraphTriple[]>();
  for (const t of closure) bySubject.set(t.subject, [...(bySubject.get(t.subject) ?? []), t]);
  const name = (p: string) => names[compactIri(p, model.prefixes)] ?? names[p] ?? compactIri(p, model.prefixes);
  const order = Object.keys(names);
  const rank = (p: string) => {
    const i = order.findIndex((k) => k === p || k === compactIri(p, model.prefixes));
    return i === -1 ? order.length : i;
  };

  const value = (term: string, literal: boolean | undefined, language: string | undefined, seen: Set<string>): RelationValue => {
    if (literal) return { kind: 'value', value: { type: 'literal', value: term, ...(language ? { language } : {}) } };
    if (isIri(term) || seen.has(term) || !bySubject.has(term)) return { kind: 'value', value: isIri(term) ? { type: 'iri', iri: term } : { type: 'expression', id: term } };
    const inner = new Set(seen).add(term);
    const own = bySubject.get(term)!;
    const first = own.find((t) => t.predicate === `${RDF}first`);
    if (first) {
      const items: RelationValue[] = [];
      for (let node: string | undefined = term, guard = 0; node && node !== `${RDF}nil` && guard < 10_000; guard++) {
        const cell: GraphTriple[] = bySubject.get(node) ?? [];
        const head = cell.find((t) => t.predicate === `${RDF}first`);
        if (head) items.push(value(head.object, head.literal, head.language, inner));
        node = cell.find((t) => t.predicate === `${RDF}rest`)?.object;
        if (node && inner.has(node)) break;
        if (node) inner.add(node);
      }
      return { kind: 'list', items };
    }
    return { kind: 'blank', id: term, rows: group(own, (t) => t.predicate, (t) => value(t.object, t.literal, t.language, inner)) };
  };

  function group(list: GraphTriple[], key: (t: GraphTriple) => string, val: (t: GraphTriple) => RelationValue, incoming = false): RelationRow[] {
    const rows = new Map<string, RelationRow>();
    for (const t of list) {
      const p = key(t);
      const row = rows.get(p) ?? { predicate: p, label: incoming ? `← ${name(p)}` : name(p), values: [], ...(incoming ? { incoming: true as const } : {}) };
      rows.set(p, row);
      row.values.push(val(t));
    }
    return [...rows.values()].sort((a, b) => rank(a.predicate) - rank(b.predicate));
  }

  const statements = model.entities[id]?.statements ?? [];
  const lineOf = (t: GraphTriple) => statements.find((s) => s.predicate === t.predicate && termOf(s.value) === t.object)?.line;
  const own = triples.filter((t) => t.subject === id);
  const pointing = triples.filter((t) => t.object === id && t.subject !== id);
  return [
    ...group(own, (t) => t.predicate, (t) => ({ ...value(t.object, t.literal, t.language, new Set()), line: lineOf(t) })),
    ...group(pointing, (t) => t.predicate, (t) => ({ kind: 'value', value: { type: 'iri', iri: t.subject } }), true),
  ];
}
