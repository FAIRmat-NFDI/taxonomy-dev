import { useMemo, useState } from 'react';
import { useMediaQuery, useTheme } from '@mui/material';
import { ACTIONS, EVENTS, Joyride, type EventHandler } from 'react-joyride';
import { useIssuePermission } from '@/hooks/useIssues';
import { useOntology, useSelectedNode } from '@/hooks/useOntology';
import { tourEnded, useAppDispatch, useAppSelector } from '@/store';
import { exampleNode, tourSteps } from './steps';
import { TourCard } from './TourCard';

const SEEN_KEY = 'tp.tour.seen';

function readSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return true; // storage unavailable: don't show the tour on every visit
  }
}

/**
 * Guided tour of /doc (desktop): starts by itself on the first visit, later from the "Tour" button.
 * React Joyride highlights, scrolls and keeps the order; the card is MUI (TourCard), the texts are in steps.ts.
 */
export function GuidedTour() {
  const dispatch = useAppDispatch();
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up('md'), { noSsr: true });
  const { status, model, access } = useOntology();
  const [selected, select] = useSelectedNode();
  const requested = useAppSelector((s) => s.ui.tourRequested);
  const [seen, setSeen] = useState(readSeen);

  const canWrite = useIssuePermission().canCreate && !!access?.canComment;
  const steps = useMemo(() => tourSteps(canWrite), [canWrite]);

  if (!isDesktop || status !== 'ready' || !model || (seen && !requested)) return null;

  const onEvent: EventHandler = ({ type, action }, controls) => {
    if (type === EVENTS.TOUR_START && !(selected && model.entities[selected])) {
      const example = exampleNode(model);
      if (example) select(example);
    }
    if (type === EVENTS.STEP_AFTER && action === ACTIONS.CLOSE) controls.skip(); // Escape ends the tour
    if (type === EVENTS.TOUR_END) {
      try {
        localStorage.setItem(SEEN_KEY, '1');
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
      // The page itself never scrolls (panes do): keep the overlay from making it taller.
      styles={{ overlay: { height: '100vh', overflow: 'hidden' } }}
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
