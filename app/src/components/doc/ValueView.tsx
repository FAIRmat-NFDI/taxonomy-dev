import { Chip, Link } from '@mui/material';
import { compactIri, type NodeValue, type OntologyModel } from '@/api';
import { useNodeFacts } from '@/hooks/usePresets';
import { NodeLink } from './NodeLink';

/** A value: a literal (with language), a link to a node of the file (by its name in the view), or an external IRI. */
export function ValueView({ model, value }: { model: OntologyModel; value: NodeValue }) {
  const { facts } = useNodeFacts();
  switch (value.type) {
    case 'literal':
      return (
        <>
          <span style={{ whiteSpace: 'pre-wrap' }}>{value.value}</span>
          {value.language && <Chip label={value.language} size="small" variant="outlined" sx={{ ml: 1, height: 18 }} />}
        </>
      );
    case 'iri': {
      const node = facts(value.iri);
      if (node && !node.external) return <NodeLink id={value.iri}>{node.label}</NodeLink>;
      return /^https?:/.test(value.iri) ? (
        <Link href={value.iri} target="_blank" rel="noreferrer">
          {compactIri(value.iri, model.prefixes)}
        </Link>
      ) : (
        <>{compactIri(value.iri, model.prefixes)}</>
      );
    }
    case 'expression':
      return <NodeLink id={value.id}>{facts(value.id)?.label ?? value.id}</NodeLink>;
    case 'list':
      return <>({value.items.map((v, i) => (i ? [', ', <ValueView key={i} model={model} value={v} />] : <ValueView key={i} model={model} value={v} />))})</>;
  }
}
