import type { LoadedSource, OntologyModel, ViewPanel } from '@/api';

/** What every panel renderer gets: its config and the selected thing. */
export interface PanelProps {
  panel: ViewPanel;
  model: OntologyModel;
  text: string | null;
  source: LoadedSource;
  nodeId: string;
  nameOf: (id: string) => string;
  onSelect: (id: string) => void;
}
