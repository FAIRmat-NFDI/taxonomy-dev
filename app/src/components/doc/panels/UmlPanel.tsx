import { useMemo } from 'react';
import { Box, Skeleton, Typography } from '@mui/material';
import { useViewPanel } from '@/hooks/usePresets';
import { GraphCanvas } from '../graph/GraphCanvas';
import { SectionCard } from '../SectionCard';
import { BackTo, PanelBadge, PanelHint } from './PanelHead';
import { PanelRows } from './RowsPanel';
import { useCentre, type PanelProps } from './panelProps';
import { umlElements } from './uml';

/** A "uml" panel: the class diagram around the selected thing from its query's rows (double-click a box to centre the diagram on it). */
export default function UmlPanel({ panel, model, text, source, nodeId, nameOf, heading }: PanelProps) {
  const [centre, setCentre] = useCentre(nodeId);
  const run = useViewPanel(panel.query, text, `${source.branch}@${source.commit ?? ''}`, centre);
  const elements = useMemo(() => (run.data ? umlElements(model, centre, run.data, nameOf) : []), [run.data, model, centre, nameOf]);
  const shown = run.data?.length ? elements : [];
  const actions = (
    <>
      <BackTo nodeId={nodeId} centre={centre} nameOf={nameOf} onBack={setCentre} />
      {heading?.menu}
    </>
  );
  return (
    <SectionCard title={heading?.title ?? panel.title} badge={<PanelBadge panel={panel} />} actions={actions} flush={!!shown.length}>
      {shown.length > 0 && <PanelHint panel={panel} inset />}
      {!shown.length && <PanelHint panel={panel} />}
      {run.error ? (
        <Typography variant="body2" color="error">
          The {panel.title} query failed: {run.error.message}
        </Typography>
      ) : !run.data && run.isPending && run.fetchStatus !== 'idle' ? (
        <Skeleton variant="rounded" height={64} />
      ) : shown.length ? (
        <GraphCanvas elements={shown} rootId={centre} onExpand={setCentre} extraStyle={panel.style.rules} layout={panel.layout} height={320} label={`${panel.title} diagram`} />
      ) : (
        <Typography variant="body2" color="text.secondary">
          Nothing for this node.
        </Typography>
      )}
      {panel.notes && (
        <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
          <PanelRows query={panel.notes} title={`${panel.title} notes`} model={model} text={text} source={source} nodeId={centre} />
        </Box>
      )}
    </SectionCard>
  );
}
