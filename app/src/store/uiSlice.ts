import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { readShowDeprecated } from './preferences';

/**
 * Work in progress that is not a network request (e.g. laying out a graph).
 * Each task has an id (so start/end pair up) and a label shown in the busy overlay.
 */
export interface UiState {
  tasks: Record<string, string>;
  /** The user asked for the guided tour (account menu). */
  tourRequested: boolean;
  /** Deprecated entries in the tree, the chips and the graphs (account menu; remembered in a cookie). */
  showDeprecated: boolean;
}

const initialState: UiState = { tasks: {}, tourRequested: false, showDeprecated: readShowDeprecated() };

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
    showDeprecatedSet: (state, action: PayloadAction<boolean>) => {
      state.showDeprecated = action.payload;
    },
  },
});

export const { busyStarted, busyEnded, tourRequested, tourEnded, showDeprecatedSet } = uiSlice.actions;
export const uiReducer = uiSlice.reducer;
