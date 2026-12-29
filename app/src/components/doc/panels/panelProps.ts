import { useState, type ReactNode } from 'react';
import type { LoadedSource, OntologyModel, ViewPanel } from '@/api';

/** What every panel renderer gets: its config and the selected thing. */
export interface PanelProps {
  panel: ViewPanel;
  model: OntologyModel;
  text: string | null;
  source: LoadedSource;
  nodeId: string;
  nameOf: (id: string) => string;
  /** In a group: the group's title and the menu that chooses among its panels (shown instead of the panel's title). */
  heading?: { title: string; menu: ReactNode };
}

/**
 * The thing a drawn panel is centred on: the page's, until a double-click centres the panel on another. The page's
 * own thing stays (a panel never changes it); a new page thing centres it again.
 */
export function useCentre(nodeId: string) {
  const [moved, setMoved] = useState<{ from: string; to: string } | null>(null);
  const centre = moved?.from === nodeId ? moved.to : nodeId;
  return [centre, (id: string) => setMoved(id === nodeId ? null : { from: nodeId, to: id })] as const;
}

/** Double-click in a graph panel: the view's graph (no own draw query) opens the node's page; a diagram centres itself. */
export const opensPage = (panel: ViewPanel) => panel.as === 'graph' && !panel.query;

/** The sections in config order: a lone panel, or the panels of one group at the place of its first. */
export function sectionsOf(panels: ViewPanel[]): ViewPanel[][] {
  const sections: ViewPanel[][] = [];
  const groups = new Map<string, ViewPanel[]>();
  for (const panel of panels) {
    const group = panel.group && groups.get(panel.group);
    if (group) group.push(panel);
    else {
      sections.push([panel]);
      if (panel.group) groups.set(panel.group, sections.at(-1)!);
    }
  }
  return sections;
}
