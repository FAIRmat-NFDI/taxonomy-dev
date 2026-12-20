import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

/**
 * Work in progress that is not a network request (e.g. laying out a graph).
 * Each task has an id (so start/end pair up) and a label shown in the busy overlay.
 */
export interface UiState {
  tasks: Record<string, string>;
  /** The user asked for the guided tour ("Tour" button). */
  tourRequested: boolean;
}

const initialState: UiState = { tasks: {}, tourRequested: false };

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
  },
});

export const { busyStarted, busyEnded, tourRequested, tourEnded } = uiSlice.actions;
export const uiReducer = uiSlice.reducer;
