import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { config } from '@/config';

/** Which version of the ontology every view shows. */
export interface SourceState {
  branch: string;
}

/** Start on the branch in the URL (`?branch=`), so a reload does not flash the default branch first. */
const urlBranch = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('branch') : null;
const initialState: SourceState = { branch: urlBranch || config.source.branch };

const sourceSlice = createSlice({
  name: 'source',
  initialState,
  reducers: {
    branchSelected: (state, action: PayloadAction<string>) => {
      state.branch = action.payload;
    },
  },
});

export const { branchSelected } = sourceSlice.actions;
export const sourceReducer = sourceSlice.reducer;
