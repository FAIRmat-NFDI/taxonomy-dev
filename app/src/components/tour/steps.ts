import type { Step } from 'react-joyride';
import type { OntologyModel } from '@/api';

/** Elements are marked with `data-tour="…"`; whole panes are found by their landmark name. */
const mark = (name: string) => `[data-tour="${name}"]`;

/** Texts and targets of the guided tour, in order. Edit here, not in components. */
export function tourSteps(canWriteIssues: boolean): Step[] {
  return [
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
      target: mark('notation-toggle'),
      title: 'Axioms & relations',
      content: 'The logical statements about this entry. The button switches between text and Description Logic.',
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
    {
      target: mark('graph-legend'),
      placement: 'top',
      title: 'Filter the graph',
      content: 'Click a chip to show or hide that kind of node or link.',
    },
    {
      target: 'aside[aria-label="Issues"]',
      placement: 'left',
      title: 'Issues',
      content: canWriteIssues
        ? 'Read the open issues about this entry, comment on them, or create a new one.'
        : 'Anyone can read the open issues about this entry. To write, first use Login (top right) with your GitHub account.',
    },
    {
      target: mark('branch-switch'),
      title: 'Switch the branch',
      content: 'Shows another version of the ontology. The branch is kept in the link, so you can share it.',
    },
  ];
}

/** Node opened for the tour when none is selected: the axiom and graph steps need one with relations. */
export function exampleNode(model: OntologyModel): string | null {
  const classes = Object.values(model.entities).filter((e) => e.declared && !e.deprecated && e.kinds.includes('class'));
  return (classes.find((e) => e.parents.length && e.children.length) ?? classes[0])?.iri ?? null;
}
