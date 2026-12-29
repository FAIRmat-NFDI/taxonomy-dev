import type { ReactNode } from 'react';
import type { LineSpan, LoadedSource, NodeFacts, OntologyModel, SelectRow } from '@/api';
import type { OntologyNode } from '@/hooks/usePresets';
import { LineLink } from './LineLink';
import type { PropertyRow } from './PropertySection';

const joinNodes = (nodes: ReactNode[]) => nodes.flatMap((n, i) => (i ? [', ', n] : [n]));

export interface NodeView {
  title: string;
  sections: Array<{ title?: string; rows: PropertyRow[] }>;
}

/**
 * Summary of whatever `?node=` points at, from the view (name, kind) and the file (lines, who points at it): the
 * same for a class, an anonymous expression, an axiom or the ontology itself. Null when nothing has that id.
 */
export function describeNode(facts: NodeFacts | null, source: LoadedSource, nameOf: (id: string) => string, ontology: OntologyNode | null): NodeView | null {
  if (!facts) return null;
  const lines = (spans: LineSpan[]) => (spans.length ? joinNodes(spans.map((s) => <LineLink key={s.start} source={source} span={s} />)) : '—');
  const rows: PropertyRow[] = [
    { label: 'IRI', value: facts.blank ? 'anonymous (no IRI)' : facts.id },
    { label: 'Kind', value: (facts.kind ?? '—') + (facts.external ? ' (not defined in this file)' : '') },
    { label: 'Defined at', value: lines(facts.spans) },
  ];
  for (const { group, label } of facts.facets) rows.push({ label: group, value: label });
  if (facts.blank) rows.push({ label: 'Used by', value: facts.incoming.map(nameOf).join(', ') || '—' });
  return { title: (ontology?.id === facts.id ? ontology.label : null) ?? facts.label, sections: [{ rows }] };
}

/**
 * What /doc shows before anything is selected: the ontology's name (the view's ontology query), the file's size,
 * and the view's summary rows. `accessLabel` replaces the default access text (e.g. for the published vocabulary).
 */
export function describeOntology(
  model: OntologyModel,
  source: LoadedSource,
  readOnly: boolean,
  accessLabel: string | undefined,
  ontology: OntologyNode | null,
  summary: SelectRow[] | null,
): NodeView {
  const { lineCount } = model;
  const tripleCount = model.triples.length;
  const sections: NodeView['sections'] = [
    {
      rows: [
        { label: 'Source', value: `${source.owner}/${source.repo} · ${source.branch} · ${source.path}` },
        { label: 'Access', value: accessLabel ?? (readOnly ? 'Public, read-only (sign in to comment)' : 'Signed in') },
        { label: 'Size', value: `${lineCount.toLocaleString()} lines · ${tripleCount.toLocaleString()} triples` },
      ],
    },
  ];
  const contents = (summary ?? []).filter((r) => r.label);
  if (contents.length) sections.push({ title: 'Contents', rows: contents.map((r) => ({ label: r.label!, value: r.count ?? '—' })) });
  return { title: ontology?.label ?? source.path, sections };
}
