import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { readFacets, type StoredFacets } from './preferences';

/**
 * Work in progress that is not a network request (e.g. laying out a graph).
 * Each task has an id (so start/end pair up) and a label shown in the busy overlay.
 */
export interface UiState {
  tasks: Record<string, string>;
  /** The user asked for the guided tour (account menu). */
  tourRequested: boolean;
  /** The Filters dialog is open (account menu, graph legends). */
  filtersOpen: boolean;
  /** The facet choice for every widget (Filters dialog; remembered in a cookie). */
  facets: StoredFacets;
}

const initialState: UiState = { tasks: {}, tourRequested: false, filtersOpen: false, facets: readFacets() };

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    busyStarted: (state, action: PayloadAction<{ id: string; label: string }>) => {
      state.tasks[action.payload.id] = action.payload.label;
    },
    busyEnded: (state, action: PayloadAction<string>) => {
      delete state.tasks[action.payload];
    },
    tourRequested: (state) => {
      state.tourRequested = true;
    },
    tourEnded: (state) => {
      state.tourRequested = false;
    },
    filtersOpened: (state, action: PayloadAction<boolean>) => {
      state.filtersOpen = action.payload;
    },
    facetsSet: (state, action: PayloadAction<StoredFacets>) => {
      state.facets = action.payload;
    },
  },
});

export const { busyStarted, busyEnded, tourRequested, tourEnded, filtersOpened, facetsSet } = uiSlice.actions;
export const uiReducer = uiSlice.reducer;
