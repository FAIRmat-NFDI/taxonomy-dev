import { config } from '@/config';

export const paths = {
  doc: '/doc',
  graph: '/graph',
  /** Published vocabulary: /vocab and /vocab/<term> (public, read-only). */
  vocab: '/vocab',
} as const;

/** Page panels that move into the nav drawer on small screens (see components/layout/sidebarPanels). */
export type SidebarPanel = 'hierarchy' | 'graph';

/**
 * Per-route header data, read by the AppBar via `useMatches()`.
 * `title` = big heading; `switchTo` = the view the swap button jumps to;
 * `sidebar` = panel shown at the top of the mobile nav drawer.
 */
export interface RouteHandle {
  title: string;
  switchTo?: { label: string; to: string };
  sidebar?: SidebarPanel;
  /** Public page (published vocabulary): no sign-in, branch switch, issues or view switch. */
  public?: boolean;
}

export const routeHandles = {
  doc: { title: config.branding.title, switchTo: { label: 'Graph', to: paths.graph }, sidebar: 'hierarchy' },
  graph: { title: config.branding.title, switchTo: { label: 'Doc', to: paths.doc }, sidebar: 'graph' },
  vocab: { title: `${config.branding.title} vocabulary`, sidebar: 'hierarchy', public: true },
} satisfies Record<string, RouteHandle>;
