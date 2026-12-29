import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { fileVersion } from '@/api';
import { ChipGroup } from '@/components/graphView/ChipGroup';
import { useOntology } from '@/hooks/useOntology';
import { useFacetChoice, usePresets, useSelectedView, useViewRows } from '@/hooks/usePresets';
import { facetsSet, filtersOpened, useAppDispatch, useAppSelector } from '@/store';
import { writeFacets, type StoredFacets } from '@/store/preferences';

/**
 * The Filters dialog, (title – chips) × n like the /graph overview: the views (one at a time, in the URL), then the
 * selected view's facets as its data gives them (facets.ts). A chip changes what every widget shows; no query runs again.
 */
export function FiltersDialog() {
  const dispatch = useAppDispatch();
  const { model, text, source } = useOntology();
  const loaded = usePresets();
  const [viewId, selectView] = useSelectedView();
  const presets = loaded.data ? [loaded.data.base, ...loaded.data.presets] : [];
  const view = presets.find((p) => p.id === viewId) ?? loaded.data?.base ?? null;
  const rows = useViewRows(model, text, source ? fileVersion(source) : '');
  const choice = useFacetChoice(view);
  const stored = useAppSelector((s) => s.ui.facets);
  const close = () => dispatch(filtersOpened(false));
  const save = (next: StoredFacets) => {
    writeFacets(next);
    dispatch(facetsSet(next));
  };
  const toggle = (label: string) => {
    const off = choice.off.includes(label) ? choice.off.filter((l) => l !== label) : [...choice.off, label];
    save({ ...stored, off });
  };
  const groups = rows.data?.groups ?? [];

  return (
    <Dialog open onClose={close} fullWidth maxWidth="sm" aria-labelledby="filters-title">
      <DialogTitle id="filters-title">Filters</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5}>
          <ChipGroup
            title="View"
            items={[...presets].sort((a, b) => Number(b.shown) - Number(a.shown)).map((p) => ({ id: p.id, label: p.title, hint: p.description || p.title }))}
            selected={view?.id ?? null}
            onToggle={(id) => selectView(id === loaded.data?.base.id ? null : id)}
          />
          {groups.map((g) => (
            <ChipGroup
              key={g.title}
              title={g.title}
              items={g.chips.map((c) => ({ id: c, label: c, hint: g.column ? `Show names and texts in “${c}” where the file has them` : `Show the things marked “${c}”` }))}
              selected={g.column ? (choice.columns[g.column] ?? null) : new Set(g.chips.filter((c) => !choice.off.includes(c)))}
              onToggle={(c) => (g.column ? save({ ...stored, columns: { ...stored.columns, [g.column]: c } }) : toggle(c))}
            />
          ))}
          {rows.pending && (
            <Typography variant="body2" color="text.secondary" role="status">
              Reading the view’s facets…
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => save({ off: null, columns: {} })}>Reset</Button>
        <Button onClick={close} variant="contained">
          Done
        </Button>
      </DialogActions>
    </Dialog>
  );
}
