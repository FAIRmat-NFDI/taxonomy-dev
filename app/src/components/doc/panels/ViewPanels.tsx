import { lazy, Suspense, useState, type ComponentType } from 'react';
import type { PanelRenderer } from '@/api';
import { LoadingBackdrop } from '@/components/common';
import { useViewPanels } from '@/hooks/usePresets';
import { PanelMenu } from './PanelHead';
import { sectionsOf, type PanelProps } from './panelProps';
import { RowsPanel } from './RowsPanel';

/** Cytoscape is large: loaded only when a drawn panel is first shown. */
const RENDERERS: Record<PanelRenderer, ComponentType<PanelProps>> = {
  rows: RowsPanel,
  graph: lazy(() => import('../graph/NeighbourhoodGraph')),
  uml: lazy(() => import('./UmlPanel')),
};

/**
 * The node page's sections under the Overview: the selected view's panels, in config order, each by its renderer;
 * the panels of one group are one section with a menu (the choice is kept while the page changes).
 * `only`: the renderers to show (e.g. not the graph where one is drawn already); `drawnOnly`: the ontology itself
 * gets only the graph.
 */
export function ViewPanels({ only, drawnOnly = false, ...props }: Omit<PanelProps, 'panel' | 'heading'> & { only?: PanelRenderer[]; drawnOnly?: boolean }) {
  const panels = useViewPanels().filter((p) => (!only || only.includes(p.as)) && (!drawnOnly || p.as === 'graph'));
  const [chosen, setChosen] = useState<Record<string, string>>({});
  return sectionsOf(panels).map((members) => {
    const group = members[0]!.group;
    const panel = (group && members.find((p) => p.title === chosen[group])) || members[0]!;
    const Renderer = RENDERERS[panel.as];
    const heading = group
      ? { title: group, menu: <PanelMenu panels={members} value={panel.title} label={group} onChange={(title) => setChosen((c) => ({ ...c, [group]: title }))} /> }
      : undefined;
    return (
      <Suspense key={group ?? panel.title} fallback={<LoadingBackdrop label={`Loading ${panel.title}…`} />}>
        <Renderer key={panel.title} panel={panel} heading={heading} {...props} />
      </Suspense>
    );
  });
}
