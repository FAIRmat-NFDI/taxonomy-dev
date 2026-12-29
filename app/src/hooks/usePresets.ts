import { useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { applyFacets, effectiveChoice, EMPTY_STYLE, facetedView, isIri, nodeFacts, presetsApi, type FacetChoice, type GraphPreset, type ViewPanel, type NodeFacts, type OntologyModel, type SelectRow, type ViewFacts } from '@/api';
import { useAppSelector } from '@/store';
import { useOntology } from './useOntology';

/**
 * The graph presets: the app's own files (src/api/presets/), with the ontology repository's presets/ folder on
 * top (same commit). Read once per loaded commit; waits until an ontology is loaded.
 */
export function usePresets() {
  const { source, access } = useOntology();
  const read = access && access.read !== 'login-required' ? access.read : null;
  return useQuery({
    queryKey: ['graph-presets', source?.owner, source?.repo, source?.path, source?.branch, source?.commit, read],
    enabled: !!source,
    queryFn: () => presetsApi.loadPresetsFor(source, read),
    staleTime: Infinity,
  });
}

/**
 * The selection in the URL, like `?node=`: the base (`?view=taxonomy`, none = the default base) and the filters
 * switched on (`?with=representation,signal`, none = the filters marked "default"; empty = none). Every widget on
 * the page shows the same selection. null until the presets are read.
 */
export function useSelection() {
  const loaded = usePresets();
  const [params, setParams] = useSearchParams();
  const baseId = params.get('view');
  const withParam = params.get('with');
  const selection = useMemo(
    () => (loaded.data ? presetsApi.selectView(loaded.data, baseId, withParam === null ? null : withParam.split(',').filter(Boolean)) : null),
    [loaded.data, baseId, withParam],
  );
  const set = useCallback(
    (key: 'view' | 'with', value: string | null) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      }),
    [setParams],
  );
  const defaults = loaded.data?.base.id;
  const selectBase = useCallback((id: string) => set('view', id === defaults ? null : id), [set, defaults]);
  const selectFilters = useCallback((ids: string[]) => set('with', ids.join(',')), [set]);
  const resetFilters = useCallback(() => set('with', null), [set]);
  // The router updates the URL after a navigation: until then, a second click starts from what the first one asked
  // for (both count). None in the URL = the default filters.
  const filters = loaded.data?.filters;
  const asked = useRef<{ from: string | null; on: string[] } | null>(null);
  const toggleFilter = useCallback(
    (id: string) => {
      const now = withParam === null ? (filters ?? []).filter((f) => f.default).map((f) => f.id) : withParam.split(',').filter(Boolean);
      const from = asked.current?.from === withParam ? asked.current.on : now;
      const on = from.includes(id) ? from.filter((x) => x !== id) : [...from, id];
      asked.current = { from: withParam, on };
      set('with', on.join(','));
    },
    [set, filters, withParam],
  );
  return { loaded, selection, selectBase, selectFilters, resetFilters, toggleFilter };
}

/** The facet choice in effect for a view: this browser's (Filters dialog, cookie), else the view's config. */
export function useFacetChoice(preset: GraphPreset | null): FacetChoice {
  const choice = useAppSelector((s) => s.ui.facets);
  return useMemo(() => effectiveChoice(choice, preset?.facetConfig ?? { off: [], columns: {} }), [choice, preset]);
}

/**
 * The graph a view draws for one file version: its base's queries (if it adds to the base) and its own CONSTRUCT
 * queries run in order (SPARQL worker, with limits), then in the same chain its draw query (raw rows, read through its map: the graph),
 * its labels, tree, chips and facets queries (SELECT rows; null = none). The facets apply to the rows the run gave
 * (no query runs again): `graph` without the hidden items, `full` with them (facet chips as node flags). `ownKinds`:
 * node kinds of what its own queries made. Disabled for no view or no text.
 */
export function usePresetGraph(preset: GraphPreset | null, model: OntologyModel, text: string | null, version: string) {
  const query = useQuery({
    queryKey: ['graph-preset', preset?.id, preset?.rules, preset?.base?.rules, preset?.draw, preset?.map, preset?.labels, preset?.tree, preset?.chips, preset?.facets, version],
    enabled: !!preset && !!text,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      // One chain: the base's queries first, so the view's own queries also see what the base produced.
      const baseRules = preset!.base?.rules ?? [];
      const lists = [preset!.draw, preset!.labels, preset!.tree, preset!.chips, preset!.facets];
      const run = await presetsApi.runPresetRules([...baseRules, ...preset!.rules], text!, version, lists.filter((q) => q !== undefined));
      const [draw, names, tree, chips, facets] = lists.map((q) => (q === undefined ? null : run.tables.shift()!));
      return { draw: draw ?? [], names: names ?? [], tree: tree ?? null, chips: chips ?? null, facets: facets ?? [], own: run.perRule.slice(baseRules.length).flat() };
    },
  });
  const choice = useFacetChoice(preset);
  const raw = query.data;
  const data = useMemo(() => (raw && preset ? facetedView(model, preset, raw, choice) : undefined), [raw, preset, model, choice]);
  return { data, error: query.error, isPending: query.isPending, isFetching: query.isFetching };
}

/** The selected view (`?view=`, else the default view) of the view files. */
function useView() {
  const { loaded, selection } = useSelection();
  return { loaded, view: selection?.view ?? null };
}

/** The selected view's node page panels (none until the view files are read). */
export function useViewPanels() {
  return useView().view?.panels ?? NO_PANELS;
}
const NO_PANELS: ViewPanel[] = [];

/**
 * The selected view's run for the side panels (the /doc tree, the /graph chips): the same query as its graph, so
 * it runs once. `error`: the view files or its queries failed.
 */
export function useViewRows(model: OntologyModel | null, text: string | null, version: string) {
  const { loaded, view } = useView();
  const run = usePresetGraph(model ? view : null, model!, text, version);
  return { data: run.data ?? null, pending: loaded.isPending || (!!view && !!text && run.isPending), error: loaded.error ?? run.error, style: view?.style ?? EMPTY_STYLE };
}

/** The selected view's details query (SELECT h r t with $this) for one thing: its rows. */
export function useViewDetails(text: string | null, version: string, iri: string | null) {
  const { view } = useView();
  const query = view?.details;
  const run = useQuery({
    queryKey: ['view-details', query, version, iri],
    enabled: !!query && !!text && !!iri && isIri(iri),
    staleTime: Infinity,
    retry: false,
    queryFn: () => presetsApi.runForThing(query!, iri!, text!, version),
  });
  const { columns } = useFacetChoice(view);
  const data = useMemo(() => run.data && applyFacets(run.data, new Set(), columns, view?.facetConfig.columns), [run.data, columns, view]);
  return { ...run, data };
}

/** The ontology itself (the view's "ontology" query: ?item ?label), or null when the file has none. */
export interface OntologyNode {
  id: string;
  label: string | null;
}

/** The selected view's queries over the file alone: the ontology itself, and the summary's rows (?label ?count). */
export function useViewOntology(model: OntologyModel | null, text: string | null, version: string) {
  const { view } = useView();
  return useQuery({
    queryKey: ['view-ontology', view?.ontology, view?.summary, version],
    enabled: !!model && !!text && !!view,
    staleTime: Infinity,
    retry: false,
    queryFn: async (): Promise<{ ontology: OntologyNode | null; summary: SelectRow[] | null }> => {
      const run = (query: string | undefined) => (query ? presetsApi.runSelect(query, text!, version) : Promise.resolve(null));
      const [rows, summary] = await Promise.all([run(view!.ontology), run(view!.summary)]);
      const row = rows?.find((r) => r.item && isIri(r.item));
      return { ontology: row ? { id: row.item!, label: row.label ?? null } : null, summary };
    },
  });
}

/**
 * What the selected view and the file say about nodes, for node pages, value links, issues and /vocab: `facts(id)`
 * (name, kind, lines, …; from the file alone until the view has run), the ontology itself, the summary rows and the
 * view's tree rows.
 */
export function useNodeFacts() {
  const { model, text, source } = useOntology();
  const version = `${source?.branch}@${source?.commit ?? ''}`;
  const rows = useViewRows(model, text, version);
  const file = useViewOntology(model, text, version);
  const data = rows.data;
  const view = useMemo<ViewFacts | null>(() => (data ? { graph: data.full, labels: data.labels, kinds: data.kinds, facets: data.marks } : null), [data]);
  const facts = useCallback((id: string): NodeFacts | null => (model ? nodeFacts(model, id, view) : null), [model, view]);
  return { facts, ontology: file.data?.ontology ?? null, summary: file.data?.summary ?? null, tree: data?.tree ?? null };
}

/** A panel's query of the selected view (SELECT h r t with $this) for one thing: its rows, and those of its anonymous values. */
export function useViewPanel(query: string | undefined, text: string | null, version: string, iri: string | null) {
  const { view } = useView();
  const run = useQuery({
    queryKey: ['view-panel', query, version, iri],
    enabled: !!query && !!text && !!iri && isIri(iri),
    staleTime: Infinity,
    retry: false,
    queryFn: () => presetsApi.runForThing(query!, iri!, text!, version),
  });
  // The facets: no row about a hidden thing (but the thing itself), one language per value.
  const { model } = useOntology();
  const rows = useViewRows(model, text, version).data;
  const { columns } = useFacetChoice(view);
  const data = useMemo(() => {
    if (!run.data) return run.data;
    const hidden = new Set([...(rows?.hidden ?? [])].filter((id) => id !== iri));
    return applyFacets(run.data, hidden, columns, view?.facetConfig.columns);
  }, [run.data, rows?.hidden, iri, columns, view]);
  return { ...run, data };
}
