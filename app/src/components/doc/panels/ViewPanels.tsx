import { lazy, Suspense, type ComponentType } from 'react';
import type { PanelRenderer } from '@/api';
import { LoadingBackdrop } from '@/components/common';
import { useViewPanels } from '@/hooks/usePresets';
import type { PanelProps } from './panelProps';
import { RowsPanel } from './RowsPanel';

/** Cytoscape is large: loaded only when a drawn panel is first shown. */
const RENDERERS: Record<PanelRenderer, ComponentType<PanelProps>> = {
  rows: RowsPanel,
  graph: lazy(() => import('../graph/NeighbourhoodGraph')),
  uml: lazy(() => import('./UmlPanel')),
};

/**
 * The node page's sections under the Overview: the selected view's panels, in config order, each by its renderer.
 * `only`: the renderers to show (e.g. not the graph where one is drawn already); `drawnOnly`: the ontology itself
 * gets only the graph.
 */
export function ViewPanels({ only, drawnOnly = false, ...props }: Omit<PanelProps, 'panel'> & { only?: PanelRenderer[]; drawnOnly?: boolean }) {
  const panels = useViewPanels().filter((p) => (!only || only.includes(p.as)) && (!drawnOnly || p.as === 'graph'));
  return panels.map((panel, i) => {
    const Renderer = RENDERERS[panel.as];
    return (
      <Suspense key={`${i}:${panel.title}`} fallback={<LoadingBackdrop label={`Loading ${panel.title}…`} />}>
        <Renderer panel={panel} {...props} />
      </Suspense>
    );
  });
}
