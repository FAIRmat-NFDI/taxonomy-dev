import { renderExpr, renderProp, type Expr, type OntologyModel, type Token } from '@/api';
import { isAtom } from './views';

/** One line of the structured view; `children` are indented below it. No `tokens`: a bare group. */
export interface Line {
  tokens?: Token[];
  children: Line[];
}

/** Short enough to stay on one line. */
function isFlat(e: Expr): boolean {
  switch (e.t) {
    case 'and':
    case 'or':
      return e.ops.length <= 3 && e.ops.every(isAtom);
    case 'some':
    case 'only':
      return isAtom(e.f) || ((e.f.t === 'and' || e.f.t === 'or') && isFlat(e.f));
    case 'card':
      return !e.f || isAtom(e.f);
    case 'not':
      return isAtom(e.op);
    default:
      return true;
  }
}

/** Manchester text broken into indented lines: the indentation replaces the brackets. */
export function structureOf(model: OntologyModel, e: Expr): Line[] {
  if (isFlat(e)) return [{ tokens: renderExpr(model, e), children: [] }];
  switch (e.t) {
    case 'and':
    case 'or':
      return e.ops.map((op, i) => {
        const word = i ? [{ text: `${e.t} ` }] : [];
        // An operand that is itself a list gets its own indented group.
        if (op.t === 'and' || op.t === 'or') {
          return isFlat(op) ? { tokens: [...word, ...renderExpr(model, op, true)], children: [] } : { tokens: i ? word : undefined, children: structureOf(model, op) };
        }
        const [first] = structureOf(model, op);
        return { tokens: [...word, ...(first!.tokens ?? [])], children: first!.children };
      });
    case 'some':
    case 'only':
      return [{ tokens: [...renderProp(model, e.p), { text: ` ${e.t}` }], children: structureOf(model, e.f) }];
    case 'card':
      return [{ tokens: [...renderProp(model, e.p), { text: ` ${e.op} ${e.n}` }], children: structureOf(model, e.f!) }];
    case 'not':
      return [{ tokens: [{ text: 'not' }], children: structureOf(model, e.op) }];
    default:
      return [{ tokens: renderExpr(model, e), children: [] }];
  }
}
