import { useMemo } from 'react';
import { Box, Skeleton, Stack, Typography } from '@mui/material';
import type { LoadedSource, OntologyModel } from '@/api';
import { useViewRelations } from '@/hooks/usePresets';
import { LineLink } from './LineLink';
import { PropertySection, type PropertyRow } from './PropertySection';
import { relationRows, type RelationRow, type RelationValue } from './relations';
import { SectionCard } from './SectionCard';
import { ValueView } from './ValueView';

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
        <ValueView model={model} value={value.value} />
        {line}
      </Box>
    );
  if (value.kind === 'list')
    return (
      <Box>
        <Typography variant="caption" color="text.secondary">
          list{line}
        </Typography>
        <Box component="ol" sx={{ m: 0, pl: 3 }}>
          {value.items.map((item, i) => (
            <li key={i}>
              <Value model={model} source={source} value={item} />
            </li>
          ))}
        </Box>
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

interface RelationsSectionProps {
  model: OntologyModel;
  text: string | null;
  source: LoadedSource;
  nodeId: string;
}

/**
 * Section 2 — the selected thing's links, as the view's relations query returns them (h r t), both ways.
 * Anonymous values (restrictions, lists, …) open inline with what they say.
 */
export function RelationsSection({ model, text, source, nodeId }: RelationsSectionProps) {
  const run = useViewRelations(model, text, `${source.branch}@${source.commit ?? ''}`, nodeId);
  const rows: PropertyRow[] = useMemo(
    () =>
      run.data
        ? relationRows(model, nodeId, run.data.triples, run.data.closure, run.names).map((row) => ({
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
    [run.data, run.names, model, nodeId, source],
  );
  if (run.none) return null;

  return (
    <Box data-tour="relations">
      <SectionCard title="Relations">
        {run.error ? (
          <Typography variant="body2" color="error">
            The view’s relations query failed: {run.error.message}
          </Typography>
        ) : !run.data && run.isPending && run.fetchStatus !== 'idle' ? (
          <Skeleton variant="rounded" height={64} />
        ) : rows.length ? (
          <PropertySection rows={rows} />
        ) : (
          <Typography variant="body2" color="text.secondary">
            No relations for this node.
          </Typography>
        )}
      </SectionCard>
    </Box>
  );
}
