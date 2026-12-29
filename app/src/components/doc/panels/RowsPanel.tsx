import { useMemo } from 'react';
import { Box, Skeleton, Stack, Typography } from '@mui/material';
import type { LoadedSource, OntologyModel } from '@/api';
import { useViewPanel } from '@/hooks/usePresets';
import { LineLink } from '../LineLink';
import { PropertySection, type PropertyRow } from '../PropertySection';
import { relationRows, type RelationRow, type RelationValue } from '../relations';
import { SectionCard } from '../SectionCard';
import { ValueView } from '../ValueView';
import { PanelBadge, PanelHint } from './PanelHead';
import type { PanelProps } from './panelProps';

/** Values shown per row at first (a class can have many instances). */
const MAX_VALUES = 50;

function Value({ model, source, value }: { model: OntologyModel; source: LoadedSource; value: RelationValue }) {
  const line = value.line !== undefined && (
    <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
      <LineLink source={source} span={{ start: value.line, end: value.line }} />
    </Typography>
  );
  if (value.kind === 'value')
    return (
      <Box>
        <ValueView value={value.value} />
        {line}
      </Box>
    );
  return (
    <Box>
      {line}
      <Box sx={{ borderLeft: 2, borderColor: 'divider', pl: 1.5, py: 0.25 }}>
        <Rows model={model} source={source} rows={value.rows} />
      </Box>
    </Box>
  );
}

/** Nested rows of an anonymous value: "name: values", one per line. */
function Rows({ model, source, rows }: { model: OntologyModel; source: LoadedSource; rows: RelationRow[] }) {
  return (
    <Stack spacing={0.5}>
      {rows.map((row) => (
        <Box key={row.predicate} sx={{ display: 'flex', gap: 1, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <Typography variant="body2" color="text.secondary">
            {row.label}
          </Typography>
          <Stack spacing={0.5} sx={{ minWidth: 0 }}>
            {row.values.map((v, i) => (
              <Value key={i} model={model} source={source} value={v} />
            ))}
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}

/**
 * A "rows" panel: the selected thing's links as its query returns them (h r t), both ways (e.g. Relations).
 * Anonymous values (restrictions, …) open inline with their own rows.
 */
export function RowsPanel({ panel, model, text, source, nodeId, heading }: PanelProps) {
  const run = useViewPanel(panel.query, text, `${source.branch}@${source.commit ?? ''}`, nodeId);
  const rows: PropertyRow[] = useMemo(
    () =>
      run.data
        ? relationRows(nodeId, run.data).map((row) => ({
            label: row.label,
            value: (
              <Stack spacing={0.75}>
                {row.values.slice(0, MAX_VALUES).map((v, i) => (
                  <Value key={i} model={model} source={source} value={v} />
                ))}
                {row.values.length > MAX_VALUES && (
                  <Typography variant="caption" color="text.secondary">
                    … and {row.values.length - MAX_VALUES} more
                  </Typography>
                )}
              </Stack>
            ),
          }))
        : [],
    [run.data, model, nodeId, source],
  );
  return (
    <Box data-tour="relations">
      <SectionCard title={heading?.title ?? panel.title} badge={<PanelBadge panel={panel} />} actions={heading?.menu}>
        <PanelHint panel={panel} />
        {run.error ? (
          <Typography variant="body2" color="error">
            The {panel.title} query failed: {run.error.message}
          </Typography>
        ) : !run.data && run.isPending && run.fetchStatus !== 'idle' ? (
          <Skeleton variant="rounded" height={64} />
        ) : rows.length ? (
          <PropertySection rows={rows} />
        ) : (
          <Typography variant="body2" color="text.secondary">
            Nothing for this node.
          </Typography>
        )}
      </SectionCard>
    </Box>
  );
}
