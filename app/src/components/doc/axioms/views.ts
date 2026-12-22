import type { Axiom, Expr, NodeAxiom, PropExpr } from '@/api';
import type { DiagramStyle } from './diagram';

export type AxiomView = 'structured' | 'text' | 'dl' | DiagramStyle;

export const DEFAULT_AXIOM_VIEW: AxiomView = 'structured';

/** Views of the "Axioms & relations" card, in menu order. `hint` explains how to read a notation. */
export const AXIOM_VIEWS: Array<{ id: AxiomView; label: string; hint?: string }> = [
  { id: 'structured', label: 'Manchester syntax (structured)' },
  { id: 'text', label: 'Manchester syntax' },
  { id: 'dl', label: 'Description Logic' },
  { id: 'uml', label: 'UML style', hint: 'Box = class that has everything attached to it. "=" is a fixed value, {some} and {only} are restrictions, 1..* is a cardinality.' },
  { id: 'vowl', label: 'VOWL style', hint: 'Circle = class, box on the line = property with its restriction, ∪ and ¬ = or and not.' },
  { id: 'graphol', label: 'Graphol style', hint: 'Rectangle = class, diamond = object property, ellipse = data property, octagon = individual or value. Dashed lines are the inputs of an operator.' },
  { id: 'chowlk', label: 'Chowlk / Graffoo style', hint: 'Empty box = unnamed class, ellipse = operator (⊓ and, ⊔ or, ¬ not), line = property with its restriction.' },
  { id: 'concept', label: 'Concept diagram style', hint: 'Curve = class, dot = something that must exist, arrow = property. A curve without a dot does not say that anything exists.' },
];

export const isDiagram = (view: AxiomView): view is DiagramStyle => view !== 'structured' && view !== 'text' && view !== 'dl';

/** An axiom read as "subject — relation → class expression". */
export interface AxiomLink {
  relation: 'SubClassOf' | 'EquivalentTo' | 'DisjointWith' | 'Domain' | 'Range' | 'Type';
  subject: Expr | PropExpr;
  target: Expr;
}

/** Null for axioms without that form (chains, keys, assertions, …): those stay text in every view. */
export function axiomLink(a: Axiom): AxiomLink | null {
  switch (a.t) {
    case 'sub':
      return { relation: 'SubClassOf', subject: a.lhs, target: a.rhs };
    case 'equiv':
      return { relation: 'EquivalentTo', subject: a.lhs, target: a.rhs };
    case 'disjoint':
      return a.items.length === 2 ? { relation: 'DisjointWith', subject: a.items[0]!, target: a.items[1]! } : null;
    case 'domain':
      return { relation: 'Domain', subject: a.p, target: a.c };
    case 'range':
      return { relation: 'Range', subject: a.p, target: a.c };
    case 'type':
      return { relation: 'Type', subject: a.i, target: a.c };
    default:
      return null;
  }
}

/**
 * The node's own axioms of a group that diagrams draw, together in one diagram (also simple ones,
 * e.g. a single named super class); null when there are none. Incoming axioms stay text.
 */
export function drawnAxioms(items: NodeAxiom[]): { items: NodeAxiom[]; links: AxiomLink[] } | null {
  const own = items.flatMap((item) => {
    const link = item.incoming ? null : axiomLink(item.axiom);
    return link ? [{ item, link }] : [];
  });
  return own.length ? { items: own.map((o) => o.item), links: own.map((o) => o.link) } : null;
}

/** A name or value without inner structure. */
export const isAtom = (e: Expr) => e.t === 'named' || e.t === 'top' || e.t === 'bottom' || e.t === 'literal' || e.t === 'anon';
