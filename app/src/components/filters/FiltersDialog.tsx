import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { fileVersion } from '@/api';
import { ChipGroup } from '@/components/graphView/ChipGroup';
import { useOntology } from '@/hooks/useOntology';
import { useFacetChoice, useSelection, useViewRows } from '@/hooks/usePresets';
import { facetsSet, filtersOpened, useAppDispatch, useAppSelector } from '@/store';
import { writeFacets, type StoredFacets } from '@/store/preferences';

/**
 * The Filters dialog, (title – chips) × n like the /graph overview: the bases (one at a time), the filters that add
 * to a base (each on or off; greyed out when the base does not take them), both in the URL; then the selected
 * view's facets as its data gives them (facets.ts: no query runs again).
 */
export function FiltersDialog() {
  const dispatch = useAppDispatch();
  const { model, text, source } = useOntology();
  const { loaded, selection, selectBase, toggleFilter, resetFilters } = useSelection();
  const view = selection?.view ?? null;
  const rows = useViewRows(model, text, source ? fileVersion(source) : '');
  const choice = useFacetChoice(view);
  const stored = useAppSelector((s) => s.ui.facets);
  const close = () => dispatch(filtersOpened(false));
  const save = (next: StoredFacets) => {
    writeFacets(next);
    dispatch(facetsSet(next));
  };
  const toggleFacet = (label: string) => {
    const off = choice.off.includes(label) ? choice.off.filter((l) => l !== label) : [...choice.off, label];
    save({ ...stored, off });
  };
  const set = loaded.data;
  const on = new Set(selection?.on.map((f) => f.id));
  const fits = new Set(selection?.fitting.map((f) => f.id));
  const titleOf = (id: string) => set?.bases.find((b) => b.id === id)?.title ?? id;
  const groups = rows.data?.groups ?? [];

  return (
    <Dialog open onClose={close} fullWidth maxWidth="sm" aria-labelledby="filters-title">
      <DialogTitle id="filters-title">Filters</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5}>
          {set && selection && (
            <ChipGroup
              title="Base"
              items={[...set.bases].sort((a, b) => Number(b.shown) - Number(a.shown)).map((b) => ({ id: b.id, label: b.title, hint: b.description || b.title }))}
              selected={selection.base.id}
              onToggle={selectBase}
            />
          )}
          {set && selection && set.filters.length > 0 && (
            <ChipGroup
              title="Adds to the base"
              items={set.filters.map((f) => ({
                id: f.id,
                label: f.title,
                disabled: !fits.has(f.id),
                hint: fits.has(f.id) ? f.description || f.title : `Needs the base ${f.requires.map(titleOf).join(' or ')}`,
              }))}
              selected={on}
              onToggle={toggleFilter}
            />
          )}
          {groups.map((g) => (
            <ChipGroup
              key={g.title}
              title={g.title}
              items={g.chips.map((c) => ({ id: c, label: c, hint: g.column ? `Show names and texts in “${c}” where the file has them` : `Show the things marked “${c}”` }))}
              selected={g.column ? (choice.columns[g.column] ?? null) : new Set(g.chips.filter((c) => !choice.off.includes(c)))}
              onToggle={(c) => (g.column ? save({ ...stored, columns: { ...stored.columns, [g.column]: c } }) : toggleFacet(c))}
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
        <Button
          onClick={() => {
            save({ off: null, columns: {} });
            resetFilters();
          }}
        >
          Reset
        </Button>
        <Button onClick={close} variant="contained">
          Done
        </Button>
      </DialogActions>
    </Dialog>
  );
}
