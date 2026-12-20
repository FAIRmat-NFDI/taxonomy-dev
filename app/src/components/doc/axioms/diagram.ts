import { renderExpr, renderProp, NS, type Expr, type OntologyModel, type PropExpr, type Token } from '@/api';
import { isAtom, type AxiomLink } from './views';

/**
 * Class expressions as a small tree of shapes, in the style of a known ontology notation.
 * Pure data: `layout.ts` places it, `AxiomDiagram.tsx` draws it.
 */
export type DiagramStyle = 'uml' | 'vowl' | 'graphol' | 'chowlk' | 'concept';
export type Shape = 'box' | 'rounded' | 'ellipse' | 'circle' | 'diamond' | 'octagon' | 'hexagon' | 'square' | 'blackSquare' | 'curve' | 'dot';
/** What a shape stands for; decides its colour. */
export type Role = 'class' | 'object' | 'data' | 'individual' | 'literal' | 'operator';
export type LinkEnd = 'arrow' | 'triangle' | 'diamond' | 'none';

export interface DiagramNode {
  shape: Shape;
  role: Role;
  title: Token[];
  /** Extra lines below the title (UML attributes, members of an enumeration). */
  rows: Token[][];
  /** Concept diagrams: an element of the class exists. */
  dot?: boolean;
  underline?: boolean;
  links: DiagramLink[];
}

export interface DiagramLink {
  label: Token[];
  /** Restriction, shown below the line. */
  note?: string;
  role: Role;
  dashed?: boolean;
  start?: LinkEnd;
  end: LinkEnd;
  to: DiagramNode;
}

type Restriction = Extract<Expr, { p: PropExpr }>;
const isRestriction = (e: Expr): e is Restriction => 'p' in e;
const conjuncts = (e: Expr): Expr[] => (e.t === 'and' ? e.ops.flatMap(conjuncts) : [e]);
const TOP: Expr = { t: 'top' };

class Builder {
  constructor(
    private readonly model: OntologyModel,
    private readonly style: DiagramStyle,
  ) {}

  private make(shape: Shape, role: Role, title: Token[] | string, extra: Partial<DiagramNode> = {}): DiagramNode {
    return { shape, role, title: typeof title === 'string' ? [{ text: title }] : title, rows: [], links: [], ...extra };
  }

  private propRole(p: PropExpr): Role {
    if (p.t === 'inv') return this.propRole(p.of);
    return this.model.entities[p.iri]?.kinds.includes('datatypeProperty') ? 'data' : 'object';
  }

  private byStyle<T>(values: Partial<Record<DiagramStyle, T>>, fallback: T): T {
    return values[this.style] ?? fallback;
  }

  /** A name, a value, or anything without a shape of its own (as text). */
  private atom(e: Expr): DiagramNode {
    const title = renderExpr(this.model, e);
    if (e.t === 'literal' || (e.t === 'named' && e.iri.startsWith(NS.xsd))) {
      return this.make(this.byStyle<Shape>({ graphol: 'octagon', concept: 'dot' }, 'box'), 'literal', title);
    }
    if (e.t === 'named') {
      const kinds = this.model.entities[e.iri]?.kinds ?? [];
      if (kinds.includes('individual') && !kinds.includes('class')) return this.individual(title);
    }
    if (e.t === 'named' || e.t === 'top' || e.t === 'bottom') return this.make(this.classShape, 'class', title);
    return this.make('rounded', 'operator', title);
  }

  private individual(title: Token[]) {
    const underline = this.style === 'uml' || this.style === 'chowlk';
    return this.make(this.byStyle<Shape>({ graphol: 'octagon', concept: 'dot', vowl: 'circle' }, 'box'), 'individual', title, { underline });
  }

  private get classShape(): Shape {
    return this.byStyle<Shape>({ vowl: 'circle', concept: 'curve' }, 'box');
  }

  /** The thing a `value` restriction or an enumeration names: never a class here, even if it is one too. */
  private member(e: Expr) {
    return e.t === 'named' ? this.individual(renderExpr(this.model, e)) : this.atom(e);
  }

  // ── Restrictions ──────────────────────────────────────────────────────────
  private quantifier(e: Restriction): string {
    if (e.t === 'card') {
      if (this.style === 'uml') return { min: `${e.n}..*`, max: `0..${e.n}`, exactly: e.n }[e.op];
      if (this.style === 'graphol') return { min: `(${e.n}, –)`, max: `(–, ${e.n})`, exactly: `(${e.n}, ${e.n})` }[e.op];
      return this.style === 'chowlk' ? `(${e.op} ${e.n})` : `${e.op} ${e.n}`;
    }
    if (this.style === 'uml') return `{${e.t}}`;
    if (this.style === 'graphol') return { some: 'exists', only: 'forall', value: 'exists', self: 'self' }[e.t];
    if (this.style === 'chowlk') return e.t === 'only' ? '(all)' : `(${e.t})`;
    return e.t;
  }

  private filler(e: Restriction): DiagramNode {
    if (e.t === 'self') return this.make('rounded', 'operator', 'itself');
    if (e.t === 'value') return this.member(e.v);
    const node = this.node(e.f ?? TOP);
    // Only these say that something exists.
    if (node.shape === 'curve') node.dot = e.t === 'some' || (e.t === 'card' && e.op !== 'max' && e.n !== '0');
    return node;
  }

  private restrict(node: DiagramNode, e: Restriction) {
    const label = renderProp(this.model, e.p);
    const role = this.propRole(e.p);
    if (this.style === 'uml' && e.t === 'value') {
      node.rows.push([...label, { text: ' = ' }, ...renderExpr(this.model, e.v)]);
    } else if (this.style === 'vowl') {
      const prop = this.make('box', role, label, { rows: [[{ text: this.quantifier(e) }]] });
      prop.links.push({ label: [], role, end: 'arrow', to: this.filler(e) });
      node.links.push({ label: [], role, end: 'none', to: prop });
    } else {
      node.links.push({ label, note: this.quantifier(e), role, end: 'arrow', to: this.filler(e) });
    }
  }

  // ── Expressions ───────────────────────────────────────────────────────────
  private operator(e: Expr): DiagramNode {
    const name = (symbol: string, word: string) => this.byStyle({ uml: `«${word}»`, graphol: word, concept: word }, `${symbol} ${word}`);
    const shape = this.byStyle<Shape>({ graphol: 'hexagon', vowl: 'circle', chowlk: 'ellipse' }, 'rounded');
    const operands = (node: DiagramNode, ops: Expr[]) => {
      for (const op of ops) {
        if (this.style === 'chowlk' && isRestriction(op)) this.restrict(node, op);
        else node.links.push({ label: [], role: 'operator', dashed: true, end: 'none', start: this.style === 'graphol' ? 'diamond' : undefined, to: this.node(op) });
      }
      return node;
    };
    switch (e.t) {
      case 'and':
        return operands(this.make(shape, 'operator', name('⊓', 'and')), e.ops);
      case 'or':
        return operands(this.make(shape, 'operator', name(this.style === 'vowl' ? '∪' : '⊔', 'or')), e.ops);
      case 'not':
        return operands(this.make(shape, 'operator', name('¬', 'not')), [e.op]);
      case 'oneOf': {
        if (this.style !== 'graphol') return this.make('rounded', 'operator', name('', 'one of').trim(), { rows: e.items.map((item) => renderExpr(this.model, item)) });
        return this.enumeration(e.items);
      }
      default:
        return this.atom(e);
    }
  }

  private enumeration(items: Expr[]) {
    const node = this.make('hexagon', 'operator', 'oneOf');
    for (const item of items) node.links.push({ label: [], role: 'operator', dashed: true, start: 'diamond', end: 'none', to: this.member(item) });
    return node;
  }

  private grapholRestriction(e: Restriction): DiagramNode {
    // A restriction on the inverse of a property is Graphol's black "range" square.
    let p = e.p;
    let inverse = false;
    for (; p.t === 'inv'; p = p.of) inverse = !inverse;
    const role = this.propRole(p);
    const node = this.make(inverse ? 'blackSquare' : 'square', 'operator', this.quantifier(e));
    const input = (to: DiagramNode) => node.links.push({ label: [], role: 'operator', dashed: true, start: 'diamond', end: 'none', to });
    input(this.make(role === 'data' ? 'ellipse' : 'diamond', role, renderProp(this.model, p)));
    if (e.t === 'value') input(this.enumeration([e.v]));
    else if (e.t !== 'self' && e.f && e.f.t !== 'top') input(this.node(e.f));
    else if (e.t === 'only') input(this.node(TOP));
    return node;
  }

  node(e: Expr): DiagramNode {
    if (isAtom(e)) return this.atom(e);
    if (this.style === 'graphol') return isRestriction(e) ? this.grapholRestriction(e) : this.operator(e);
    if (this.style === 'chowlk') {
      if (!isRestriction(e)) return this.operator(e);
      const blank = this.make('box', 'class', '');
      this.restrict(blank, e);
      return blank;
    }
    // UML, VOWL, concept diagrams: an intersection is one class with everything attached to it.
    const parts = conjuncts(e);
    const names = parts.filter((p): p is Expr => p.t === 'named' || p.t === 'top' || p.t === 'bottom');
    if (parts.length === 1 && !isRestriction(e)) return this.operator(e);
    const title = names.length ? names.flatMap((n, i) => [...(i ? [{ text: ' and ' }] : []), ...renderExpr(this.model, n)]) : 'Thing';
    const node = this.make(this.classShape, 'class', title);
    for (const part of parts) if (!names.includes(part)) this.attach(node, part);
    return node;
  }

  /** Adds one necessary condition to a class. */
  private attach(node: DiagramNode, e: Expr) {
    if (isRestriction(e)) this.restrict(node, e);
    else node.links.push({ label: [{ text: 'SubClassOf' }], role: 'class', end: 'triangle', to: this.node(e) });
  }

  root(links: AxiomLink[]): DiagramNode {
    const { subject, relation } = links[0]!;
    const isProp = subject.t === 'prop' || subject.t === 'inv';
    let root = isProp ? this.make('box', this.propRole(subject), renderProp(this.model, subject)) : this.node(subject);
    if (root.shape === 'curve') root.dot = true;
    if (isProp && this.style === 'graphol') {
      // Domain: everything that has the property; range: everything it points to.
      root = this.grapholRestriction({ t: 'some', p: relation === 'Range' ? { t: 'inv', of: subject } : subject, f: TOP });
    }
    for (const { target } of links) {
      if (relation === 'SubClassOf' && this.style !== 'graphol' && this.style !== 'chowlk') {
        for (const part of conjuncts(target)) this.attach(root, part);
      } else if (this.style === 'graphol') {
        const to = relation === 'DisjointWith' ? this.node({ t: 'not', op: target }) : this.node(target);
        root.links.push({ label: relation === 'Type' ? [{ text: 'instanceOf' }] : [], role: 'class', start: relation === 'EquivalentTo' ? 'arrow' : undefined, end: 'arrow', to });
      } else {
        const both = relation === 'EquivalentTo' || relation === 'DisjointWith';
        root.links.push({ label: [{ text: relation }], role: 'class', start: both ? 'arrow' : undefined, end: relation === 'SubClassOf' ? 'triangle' : 'arrow', to: this.node(target) });
      }
    }
    return root;
  }
}

/** One diagram for axioms that share their subject and relation (e.g. all "Sub class of" of a class). */
export const buildDiagram = (model: OntologyModel, links: AxiomLink[], style: DiagramStyle): DiagramNode => new Builder(model, style).root(links);
