import type { Token } from '@/api';
import { NodeLink } from '../NodeLink';

/** Rendered axiom text; names of the ontology are links. */
export function AxiomTokens({ tokens }: { tokens: Token[] }) {
  return tokens.map((token, i) =>
    token.iri ? (
      <NodeLink key={i} id={token.iri}>
        {token.text}
      </NodeLink>
    ) : (
      <span key={i}>{token.text}</span>
    ),
  );
}
