import { useMemo, useState } from 'react';
import { useMediaQuery, useTheme } from '@mui/material';
import { ACTIONS, EVENTS, Joyride, type EventHandler } from 'react-joyride';
import { useIssuePermission } from '@/hooks/useIssues';
import { useOntology, useSelectedNode } from '@/hooks/useOntology';
import { tourEnded, useAppDispatch, useAppSelector } from '@/store';
import { exampleNode, tourSteps, type TourView } from './steps';
import { TourCard } from './TourCard';

/** Each view's tour is remembered on its own. */
const seenKey = (view: TourView) => `tp.tour.seen.${view}`;

function readSeen(view: TourView): boolean {
  try {
    return localStorage.getItem(seenKey(view)) === '1';
  } catch {
    return true; // storage unavailable: don't show the tour on every visit
  }
}

/**
 * Guided tour of /doc or /graph (desktop): starts by itself on the first visit, later from the account menu.
 * React Joyride highlights, scrolls and keeps the order; the card is MUI (TourCard), the texts are in steps.ts.
 */
export function GuidedTour({ view }: { view: TourView }) {
  const dispatch = useAppDispatch();
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'), { noSsr: true });
  const { status, model, access } = useOntology();
  const [selected, select] = useSelectedNode();
  const requested = useAppSelector((s) => s.ui.tourRequested);
  const [seen, setSeen] = useState(() => readSeen(view));

  const canWrite = useIssuePermission().canCreate && !!access?.canComment;
  const steps = useMemo(() => tourSteps(view, canWrite), [view, canWrite]);

  if (!isDesktop || status !== 'ready' || !model || (seen && !requested)) return null;

  const onEvent: EventHandler = ({ type, action }, controls) => {
    if (view === 'doc' && type === EVENTS.TOUR_START && !(selected && model.entities[selected])) {
      const example = exampleNode(model);
      if (example) select(example);
    }
    if (type === EVENTS.STEP_AFTER && action === ACTIONS.CLOSE) controls.skip(); // Escape ends the tour
    if (type === EVENTS.TOUR_END) {
      try {
        localStorage.setItem(seenKey(view), '1');
      } catch {
        /* ignore */
      }
      setSeen(true);
      dispatch(tourEnded());
    }
  };

  return (
    <Joyride
      run
      continuous
      steps={steps}
      onEvent={onEvent}
      tooltipComponent={TourCard}
      // The page itself never scrolls (panes do): keep the overlay and the card from making it taller.
      styles={{ overlay: { height: '100vh', overflow: 'hidden' } }}
      floatingOptions={{ strategy: 'fixed' }}
      options={{
        skipBeacon: true,
        blockTargetInteraction: true,
        overlayClickAction: false,
        arrowColor: theme.palette.background.paper,
        spotlightPadding: 4,
        targetWaitTimeout: 5000, // the graph loads on first use
        zIndex: theme.zIndex.modal,
      }}
    />
  );
}
