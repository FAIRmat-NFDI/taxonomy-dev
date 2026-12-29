import { Lexer } from 'n3';
import type { LineSpan, OntologyModel } from '../types';
import { blankSpan, isBlankId } from './document';

/**
 * The file's Turtle for display: the blocks a node is written in, and a tokenizer for syntax highlighting (of the
 * file's own text). Read-only; nothing is written back.
 */

/** File blocks a node is written in, and (for an anonymous node) the exact lines inside them. */
export function sourceSpans(model: OntologyModel, id: string): { blocks: LineSpan[]; focus?: LineSpan } {
  const spans = model.document.nodes[id]?.spans ?? [];
  if (!isBlankId(id)) return { blocks: spans };
  const span = blankSpan(model, id)[0];
  const block = spans[0];
  if (!span) return { blocks: block ? [block] : [] };
  return { blocks: [block ?? span], focus: block && (block.start !== span.start || block.end !== span.end) ? span : undefined };
}


// ── Syntax highlighting ─────────────────────────────────────────────────────
export type TurtleTokenClass = 'iri' | 'keyword' | 'literal' | 'annotation' | 'comment' | 'punctuation' | 'plain';
export interface TurtleSegment {
  text: string;
  type: TurtleTokenClass;
}

const CLASS_OF: Record<string, TurtleTokenClass> = {
  IRI: 'iri',
  prefixed: 'iri',
  blank: 'iri',
  prefix: 'iri',
  abbreviation: 'keyword',
  '@prefix': 'keyword',
  '@base': 'keyword',
  PREFIX: 'keyword',
  BASE: 'keyword',
  literal: 'literal',
  langcode: 'annotation',
  type: 'annotation',
  typeIRI: 'annotation',
  comment: 'comment',
};

/** Splits Turtle text into highlighted segments, one array per line. Falls back to plain text if it does not lex. */
export function highlightTurtle(text: string): TurtleSegment[][] {
  const lines = text.split('\n');
  const out: TurtleSegment[][] = lines.map(() => []);
  const cursor = lines.map(() => 0);
  const push = (line: number, end: number, type: TurtleTokenClass) => {
    const source = lines[line] ?? '';
    const start = cursor[line]!;
    if (end > start) out[line]!.push({ text: source.slice(start, end), type });
    cursor[line] = Math.max(start, end);
  };
  try {
    for (const token of new Lexer({ comments: true }).tokenize(text) as Array<{ type: string; line: number; start: number; end: number; endLine?: number }>) {
      if (token.type === 'eof') break;
      const type = CLASS_OF[token.type] ?? 'punctuation';
      const first = token.line - 1;
      const last = (token.endLine ?? token.line) - 1;
      push(first, token.start, 'plain'); // whitespace / "^^" before the token
      for (let l = first; l <= last; l++) push(l, l === last ? token.end : (lines[l] ?? '').length, type);
    }
  } catch {
    return lines.map((line) => [{ text: line, type: 'plain' }]);
  }
  lines.forEach((line, i) => push(i, line.length, 'plain'));
  return out;
}
