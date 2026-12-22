import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { config } from '@/config';
import { branchSelected, selectBranch, useAppDispatch, useAppSelector } from '@/store';

/**
 * The branch shown is kept in the URL (`?branch=…`), so a reload or a shared link keeps it.
 * No parameter = the configured default branch (VITE_GH_BRANCH).
 */
export const BRANCH_PARAM = 'branch';

/** Branch in a URL query string, or null. */
export function branchFromSearch(search: string): string | null {
  return new URLSearchParams(search).get(BRANCH_PARAM) || null;
}

/** Keeps Redux in step with the URL (reload, back / forward). Call once in the layout. */
export function useBranchSync() {
  const [params] = useSearchParams();
  const dispatch = useAppDispatch();
  const current = useAppSelector(selectBranch);
  const wanted = params.get(BRANCH_PARAM) || config.source.branch;
  useEffect(() => {
    if (wanted !== current) dispatch(branchSelected(wanted));
  }, [wanted, current, dispatch]);
}

/** Switches the branch by changing the URL (the default branch leaves no parameter). */
export function useSetBranch() {
  const [, setParams] = useSearchParams();
  return useCallback(
    (branch: string) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        if (branch && branch !== config.source.branch) next.set(BRANCH_PARAM, branch);
        else next.delete(BRANCH_PARAM);
        return next;
      }),
    [setParams],
  );
}

/** `?branch=…` to append to in-app links, so switching views keeps the branch ('' for the default). */
export function useBranchQuery(): string {
  const branch = useAppSelector(selectBranch);
  return branch && branch !== config.source.branch ? `?${new URLSearchParams({ [BRANCH_PARAM]: branch })}` : '';
}
