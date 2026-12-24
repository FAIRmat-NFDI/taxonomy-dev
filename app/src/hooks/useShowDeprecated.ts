import { useCallback } from 'react';
import { showDeprecatedSet, useAppDispatch, useAppSelector } from '@/store';
import { writeShowDeprecated } from '@/store/preferences';

/** Whether deprecated entries are shown, and a toggle that also remembers the choice in this browser. */
export function useShowDeprecated(): [boolean, () => void] {
  const shown = useAppSelector((s) => s.ui.showDeprecated);
  const dispatch = useAppDispatch();
  const toggle = useCallback(() => {
    writeShowDeprecated(!shown);
    dispatch(showDeprecatedSet(!shown));
  }, [dispatch, shown]);
  return [shown, toggle];
}
