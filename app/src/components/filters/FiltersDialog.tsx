import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { fileVersion } from '@/api';
import { ChipGroup } from '@/components/graphView/ChipGroup';
import { useOntology } from '@/hooks/useOntology';
import { useSelection, useViewRows } from '@/hooks/usePresets';
import { filtersOpened, languageSet, technicalSet, useAppDispatch, useAppSelector } from '@/store';
import { writeLanguage, writeTechnical } from '@/store/preferences';

/**
 * The Filters dialog, (title – chips) × n like the /graph overview: the bases (one at a time) and the filters (each
 * on or off: adding to the base or hiding things; greyed out when the base does not take them), both in the URL;
 * then the names (annotated: the queries' labels; technical: IRIs with the file's prefixes, e.g. skos:prefLabel) and
 * the languages the view's rows name things in, when there are two or more (narrow.ts: no query runs again).
 */
export function FiltersDialog() {
  const dispatch = useAppDispatch();
  const { model, text, source } = useOntology();
  const { loaded, selection, selectBase, toggleFilter, resetFilters } = useSelection();
  const rows = useViewRows(model, text, source ? fileVersion(source) : '');
  const close = () => dispatch(filtersOpened(false));
  const pickLanguage = (lang: string | null) => {
    writeLanguage(lang);
    dispatch(languageSet(lang));
  };
  const technical = useAppSelector((s) => s.ui.technical);
  const pickNames = (names: string) => {
    writeTechnical(names === 'technical');
    dispatch(technicalSet(names === 'technical'));
  };
  const set = loaded.data;
  const on = new Set(selection?.on.map((f) => f.id));
  const fits = new Set(selection?.fitting.map((f) => f.id));
  const titleOf = (id: string) => set?.bases.find((b) => b.id === id)?.title ?? id;
  const languages = rows.data?.languages ?? [];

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
              title="Filters"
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
          <ChipGroup
            title="Names"
            items={[
              { id: 'annotated', label: 'Annotated', hint: 'Names as the file labels them (prefLabel, Sub class of, HasSignal)' },
              { id: 'technical', label: 'Technical', hint: 'Names as IRIs with the file’s prefixes (skos:prefLabel, rdfs:subClassOf, rep:HasSignal)' },
            ]}
            selected={technical ? 'technical' : 'annotated'}
            onToggle={pickNames}
          />
          {languages.length > 1 && (
            <ChipGroup
              title="Language"
              items={languages.map((l) => ({ id: l, label: l, hint: `Show names and texts in “${l}” where the file has them` }))}
              selected={rows.data?.lang ?? null}
              onToggle={pickLanguage}
            />
          )}
          {rows.pending && (
            <Typography variant="body2" color="text.secondary" role="status">
              Reading the view’s languages…
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button
          onClick={() => {
            pickLanguage(null);
            pickNames('annotated');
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
