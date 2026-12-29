import { DataFactory, Parser, type Quad } from 'n3';
import { AppError } from '../errors';
import type { LineSpan } from '../types';

/** A triple of the file, where it is written: the line that completed it and its statement block (`subject … .`). */
export interface LocatedQuad {
  quad: Quad;
  line: number;
  block: LineSpan;
}

/**
 * Blank nodes get ids from a per-parse counter (b0, b1, …), so the same file
 * always yields the same ids — they can be used in URLs (`?node=b12`).
 */
function stableFactory() {
  let next = 0;
  return { ...DataFactory, blankNode: (name?: string) => DataFactory.blankNode(name ?? `b${next++}`) };
}

/** N3.js ≥ 2.13 token observers (not yet in @types/n3). */
interface LexToken {
  type: string;
  line: number;
}
type ParseWithTokens = (
  input: string,
  callbacks: {
    onQuad: (error: Error | null, quad: Quad | null) => void;
    onToken: (token: LexToken) => void;
    onTokenEnd: (token: LexToken) => void;
  },
) => void;

const OPEN = new Set(['[', '(']);
const CLOSE = new Set([']', ')']);

/**
 * The RDF adaptor's reading half: Turtle → N3 quads, each with where it is written (N3.js token positions: the line of
 * the token that completed it, and its top-level statement). Runs in the SPARQL worker (see sparqlStore.ts).
 */
export function parseTurtle(source: string, baseIRI?: string): Promise<LocatedQuad[]> {
  const parser = new Parser({ format: 'text/turtle', baseIRI, factory: stableFactory(), blankNodePrefix: '_:l' });
  const located: Array<{ quad: Quad; line: number; statement: number }> = [];
  const statements: LineSpan[] = [];

  let line = 1;
  let depth = 0;
  let statementStart: number | null = null;
  /** Inside @prefix/@base (ends with ".") or SPARQL-style PREFIX/BASE (ends after its IRI). */
  let directive: 'turtle' | 'sparql' | null = null;

  return new Promise((resolve, reject) => {
    try {
      (parser.parse as unknown as ParseWithTokens).call(parser, source, {
        onToken: (token) => {
          line = token.line;
          if (token.type === 'eof') return;
          if (statementStart === null && depth === 0) {
            statementStart = token.line;
            directive = /^@(prefix|base)$/.test(token.type) ? 'turtle' : /^(PREFIX|BASE)$/.test(token.type) ? 'sparql' : null;
          }
          if (OPEN.has(token.type)) depth++;
          if (CLOSE.has(token.type)) depth--;
        },
        onTokenEnd: (token) => {
          // A statement ends at "." on the top level; SPARQL-style PREFIX/BASE end after their IRI.
          const sparqlDirectiveEnd = directive === 'sparql' && token.type === 'IRI';
          if (depth === 0 && statementStart !== null && (token.type === '.' || sparqlDirectiveEnd)) {
            if (!directive) statements.push({ start: statementStart, end: token.line });
            statementStart = null;
            directive = null;
          }
        },
        onQuad: (error, quad) => {
          if (error) return reject(new AppError('PARSE_ERROR', error.message, error));
          if (!quad) return resolve(located.map(({ quad, line, statement }) => ({ quad, line, block: statements[statement] ?? { start: line, end: line } })));
          located.push({ quad, line, statement: statements.length });
        },
      });
    } catch (e) {
      reject(e instanceof AppError ? e : new AppError('PARSE_ERROR', (e as Error).message, e));
    }
  });
}
