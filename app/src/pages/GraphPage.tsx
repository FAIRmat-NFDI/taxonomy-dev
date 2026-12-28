import { GraphLayout } from '@/components/graphView';
import { GuidedTour } from '@/components/tour/GuidedTour';

/** /graph — sidebar | graph | details. Layout skeleton; the graph features come next. */
export default function GraphPage() {
  return (
    <>
      <GraphLayout />
      <GuidedTour view="graph" />
    </>
  );
}
