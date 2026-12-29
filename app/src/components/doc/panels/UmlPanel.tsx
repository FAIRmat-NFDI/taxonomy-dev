import { useMemo } from 'react';
import { Skeleton, Typography } from '@mui/material';
import { useViewPanel } from '@/hooks/usePresets';
import { GraphCanvas } from '../graph/GraphCanvas';
import { SectionCard } from '../SectionCard';
import type { PanelProps } from './panelProps';
import { umlElements } from './uml';

/** A "uml" panel: the class diagram around the selected thing from its query's rows (double-click a box to open it). */
export default function UmlPanel({ panel, model, text, source, nodeId, nameOf, onSelect }: PanelProps) {
  const run = useViewPanel(panel.query, text, `${source.branch}@${source.commit ?? ''}`, nodeId);
  const elements = useMemo(() => (run.data ? umlElements(model, nodeId, run.data, nameOf) : []), [run.data, model, nodeId, nameOf]);
  const shown = run.data?.length ? elements : [];
  return (
    <SectionCard title={panel.title} flush={!!shown.length}>
      {run.error ? (
        <Typography variant="body2" color="error">
          The {panel.title} query failed: {run.error.message}
        </Typography>
      ) : !run.data && run.isPending && run.fetchStatus !== 'idle' ? (
        <Skeleton variant="rounded" height={64} />
      ) : shown.length ? (
        <GraphCanvas elements={shown} rootId={nodeId} onExpand={onSelect} extraStyle={panel.style.rules} height={320} label={`${panel.title} diagram`} />
      ) : (
        <Typography variant="body2" color="text.secondary">
          Nothing for this node.
        </Typography>
      )}
    </SectionCard>
  );
}
