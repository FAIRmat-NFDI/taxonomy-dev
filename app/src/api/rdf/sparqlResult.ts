/** What a SPARQL query returned, reduced to what the graph needs. Plain data (crosses the worker boundary). */
export type SparqlResult =
  | { kind: 'select'; rows: number; variables: string[]; iris: string[]; table: SelectRow[] }
  | { kind: 'construct'; rows: number; iris: string[]; triples: GraphTriple[] }
  | { kind: 'ask'; value: boolean };

/** One SELECT row: each bound variable's value (an IRI, a blank-node id or a literal's text). */
export type SelectRow = Record<string, string>;

/**
 * A CONSTRUCT triple (h r t), e.g. from a graph preset. Terms are IRIs or blank-node ids (the model's ids,
 * see sparqlStore.ts); a literal object is flagged.
 */
export interface GraphTriple {
  subject: string;
  predicate: string;
  object: string;
  literal?: true;
  /** A literal's language tag. */
  language?: string;
}

/** Minimal RDF/JS term shape (Oxigraph terms implement it). */
interface Term {
  termType: string;
  value: string;
  language?: string;
}
interface QuadLike {
  subject: Term;
  predicate: Term;
  object: Term;
}

/** True for a CONSTRUCT or DESCRIBE query: its first query keyword, after the prologue (IRIs and comments skipped). */
export function isGraphQuery(query: string): boolean {
  const keyword = /\b(SELECT|CONSTRUCT|DESCRIBE|ASK)\b/i.exec(query.replace(/<[^<>\s]*>/g, ' ').replace(/#[^\n]*/g, ' '));
  return !!keyword && /^(CONSTRUCT|DESCRIBE)$/i.test(keyword[1]!);
}

/**
 * Oxigraph's `query()` output → SparqlResult. SELECT rows are Maps (variable → term), CONSTRUCT /
 * DESCRIBE return quads, ASK a boolean. `iris` holds IRIs only; CONSTRUCT `triples` keep every triple (blank
 * nodes by id, literals flagged), SELECT `table` each row's values. `query`: an empty array is a SELECT's or a CONSTRUCT's; the query tells.
 */
export function toSparqlResult(output: unknown, query?: string): SparqlResult {
  if (typeof output === 'boolean') return { kind: 'ask', value: output };
  if (!Array.isArray(output)) throw new Error('Unsupported SPARQL result.');
  if (!output.length && query !== undefined && isGraphQuery(query)) return { kind: 'construct', rows: 0, iris: [], triples: [] };
  const iris = new Set<string>();
  const add = (t: Term | undefined) => {
    if (t?.termType === 'NamedNode') iris.add(t.value);
  };
  if (output.length && !(output[0] instanceof Map)) {
    const triples: GraphTriple[] = [];
    for (const q of output as QuadLike[]) {
      add(q.subject);
      add(q.object);
      const t: GraphTriple = { subject: q.subject.value, predicate: q.predicate.value, object: q.object.value };
      if (q.object.termType === 'Literal') t.literal = true;
      if (q.object.language) t.language = q.object.language;
      triples.push(t);
    }
    return { kind: 'construct', rows: output.length, iris: [...iris], triples };
  }
  const variables = new Set<string>();
  const table: SelectRow[] = [];
  for (const row of output as Map<string, Term>[]) {
    const values: SelectRow = {};
    for (const [name, term] of row) {
      variables.add(name);
      add(term);
      if (term) values[name] = term.value;
    }
    table.push(values);
  }
  return { kind: 'select', rows: output.length, variables: [...variables], iris: [...iris], table };
}

/**
 * Prepends the ontology's prefixes on one line, so queries can use them without declaring them
 * (declarations in the query win). One line keeps error positions easy to map back (see `queryErrorMessage`).
 */
export function withPrefixes(query: string, prefixes: Record<string, string>): string {
  const head = Object.entries(prefixes)
    .map(([p, iri]) => `PREFIX ${p}: <${iri}>`)
    .join(' ');
  return head ? `${head}\n${query}` : query;
}

/** Engine error with "at line:column" pointing into the user's query (the prefix line is not counted). */
export function queryErrorMessage(message: string, prefixed: boolean): string {
  if (!prefixed) return message;
  return message.replace(/(\d+):(\d+)/, (match, line: string, col: string) => (Number(line) > 1 ? `${Number(line) - 1}:${col}` : match));
}
