import type { Step } from 'react-joyride';
import { isBlankId, type SelectRow } from '@/api';

export type TourView = 'doc' | 'graph';

/** Elements are marked with `data-tour="…"`; whole panes are found by their landmark name. */
const mark = (name: string) => `[data-tour="${name}"]`;

// Steps both views share
const LEGEND: Step = {
  target: mark('graph-legend'),
  placement: 'top',
  title: 'Filter the graph',
  content: 'Click a chip to show or hide that kind of node or link.',
};

const FILTERS: Step = {
  target: mark('view-line'),
  placement: 'top',
  title: 'Views and filters',
  content: 'The base draws the ontology one way (e.g. OWL, Taxonomy, RDF); filters add to it (e.g. HasSignal) or hide things (e.g. deprecated ones) in the tree, the chips and the graphs at once. Filters (also in the menu at the top right) chooses them and the language.',
};

const BRANCH: Step = {
  target: mark('branch-switch'),
  title: 'Switch the branch',
  content: 'Shows another version of the ontology. The branch is kept in the link, so you can share it.',
};

const issues = (canWrite: boolean): Step => ({
  target: 'aside[aria-label="Issues"]',
  placement: 'left',
  title: 'Issues',
  content: canWrite
    ? 'Read the open issues about this entry, comment on them, or create a new one.'
    : 'Anyone can read the open issues about this entry. To write, first use Login (top right) with your GitHub account.',
});

const docSteps = (canWrite: boolean): Step[] => [
  {
    target: mark('view-switch'),
    title: 'Doc and Graph view',
    content: 'You are in the Doc view. This button opens the whole ontology as a graph; there it brings you back.',
  },
  {
    target: mark('search'),
    title: 'Search',
    content: 'Find classes, properties and individuals by name. The tree shows only the matches while you type.',
  },
  {
    target: 'nav[aria-label="Ontology hierarchy"]',
    placement: 'right',
    title: 'Browse the hierarchy',
    content: 'Click an arrow to expand or collapse a branch. Click a name to open its details.',
  },
  {
    target: mark('source-toggle'),
    title: 'Overview or code',
    content: 'Switch between the readable overview and the Turtle source of this entry.',
  },
  {
    target: mark('relations'),
    title: 'Relations',
    content: 'The links of this entry, both ways. Anonymous parts (restrictions, lists) open inline.',
  },
  {
    target: mark('graph-controls'),
    title: 'Adjust the graph',
    content: 'Degree sets how many steps from the entry are shown. The menu follows all, inward or outward links.',
  },
  {
    target: mark('graph-canvas'),
    placement: 'top',
    title: 'Explore the graph',
    content: 'Click a node to see its full name. Double-click it to open that node and its own graph.',
  },
  LEGEND,
  FILTERS,
  issues(canWrite),
  BRANCH,
];

const graphSteps = (canWrite: boolean): Step[] => [
  {
    target: mark('view-switch'),
    title: 'Graph and Doc view',
    content: 'You are in the Graph view, which draws the whole ontology. This button brings you back to the Doc view.',
  },
  {
    target: mark('search'),
    title: 'Search',
    content: 'Find classes and properties by name. Only the matching chips are shown while you type.',
  },
  {
    target: 'nav[aria-label="Graph sidebar"]',
    placement: 'right',
    title: 'Find an entry in the graph',
    content: 'Click a chip to zoom to that entry. Click it again to see the whole graph.',
  },
  {
    target: mark('graph-canvas'),
    placement: 'right',
    title: 'Explore the graph',
    content:
      'Click a node to see its full name. Double-click it to show only its neighbourhood; degree and direction controls then appear above the graph.',
  },
  LEGEND,
  FILTERS,
  {
    target: mark('sparql'),
    placement: 'top',
    title: 'Query with SPARQL',
    content: 'Type a query and run it: the graph then shows only the results. The clear button brings everything back.',
  },
  {
    target: 'aside[aria-label="Graph details"]',
    placement: 'left',
    title: 'Details',
    content: 'Overview and axioms of the selected entry. The link icon opens the same entry in the Doc view.',
  },
  issues(canWrite),
  BRANCH,
];

/** Texts and targets of a view's guided tour, in order. Edit here, not in components. */
export const tourSteps = (view: TourView, canWriteIssues: boolean): Step[] =>
  view === 'doc' ? docSteps(canWriteIssues) : graphSteps(canWriteIssues);

/**
 * Node opened for the /doc tour when none is selected: the relations and graph steps need one with relations, so
 * the first of the view's tree rows that has a parent and children, else the first row.
 */
export function exampleNode(tree: SelectRow[] | null): string | null {
  const rows = (tree ?? []).filter((r) => r.item && !isBlankId(r.item));
  const parents = new Set(rows.map((r) => r.parent));
  return (rows.find((r) => r.parent && r.parent !== r.item && parents.has(r.item)) ?? rows[0])?.item ?? null;
}
