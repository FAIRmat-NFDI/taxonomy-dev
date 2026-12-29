import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import type { ElementDefinition, LayoutOptions } from 'cytoscape';

/**
 * WebVOWL-style layout: the same d3-force model WebVOWL uses, run to rest before the graph is shown,
 * then handed to Cytoscape as positions. The model stays alive: dragging a node pins it to the pointer
 * and wakes the forces, so its neighbours follow; on release it is let go and everything comes to rest.
 *  - every class is the hub of its sub-classes; leaves sit on a short, stiff link, so they form a ring
 *    around their parent;
 *  - links between hubs are longer, growing with both hubs' size, so the rings don't overlap;
 *  - non-taxonomy links are weaker, so they don't drag groups together;
 *  - nodes repel each other (siblings spread evenly round their parent) and a weak pull to the centre
 *    ("circular gravity") keeps separate groups and lone nodes close by.
 */

// Node size matches the canvas (labels inside the node, ~38 px).
const LEAF_DISTANCE = 52;
const HUB_DISTANCE = 60;
const PER_SQRT_DEGREE = 20;
const CHARGE = -260;
const CENTRE_PULL = 0.04;
const NODE_RADIUS = 24;

interface Node extends SimulationNodeDatum {
  id: string;
  /** Its room: the node's `radius` data (e.g. a UML box), else NODE_RADIUS. */
  radius: number;
}
interface Link extends SimulationLinkDatum<Node> {
  taxonomy: boolean;
  distance: number;
}

/** How warm the forces are kept while a node is dragged (d3's alphaTarget; 0 = at rest). */
const DRAG_HEAT = 0.3;

/** The force model of a graph, at rest. `simulation` is stopped; `wake` / `rest` drive it (see below). */
export interface Forces {
  simulation: Simulation<Node, Link>;
  nodes: ReadonlyMap<string, Node>;
}

/** The force model of `elements`, run to rest (deterministic: d3 places nodes on a phyllotaxis spiral, no randomness). */
export function restingForces(elements: ElementDefinition[]): Forces {
  const nodes: Node[] = elements.filter((e) => e.group === 'nodes').map((e) => ({ id: e.data.id as string, radius: Number(e.data.radius) || NODE_RADIUS }));
  const radius = new Map(nodes.map((n) => [n.id, n.radius]));
  const ids = new Set(nodes.map((n) => n.id));
  const edges = elements.filter((e) => e.group === 'edges' && ids.has(e.data.source as string) && ids.has(e.data.target as string) && e.data.source !== e.data.target);

  const degree = new Map<string, number>();
  for (const e of edges) for (const end of [e.data.source as string, e.data.target as string]) degree.set(end, (degree.get(end) ?? 0) + 1);
  const links: Link[] = edges.map((e) => {
    const a = degree.get(e.data.source as string) ?? 1;
    const b = degree.get(e.data.target as string) ?? 1;
    const taxonomy = !!e.data.up; // the draw query's ?up
    // Larger nodes (e.g. UML boxes) sit further apart by their extra size.
    const extra = radius.get(e.data.source as string)! + radius.get(e.data.target as string)! - 2 * NODE_RADIUS;
    const distance = (Math.min(a, b) <= 1 ? LEAF_DISTANCE : (HUB_DISTANCE + PER_SQRT_DEGREE * (Math.sqrt(a) + Math.sqrt(b))) * (taxonomy ? 1 : 1.4)) + extra;
    return { source: e.data.source as string, target: e.data.target as string, taxonomy, distance };
  });

  const simulation = forceSimulation(nodes)
    .force(
      'link',
      forceLink<Node, Link>(links)
        .id((n) => n.id)
        .distance((l) => l.distance)
        .strength((l) => (l.taxonomy ? 0.9 : 0.25)),
    )
    .force('charge', forceManyBody<Node>().strength(CHARGE).distanceMax(600))
    .force('collide', forceCollide<Node>((n) => n.radius))
    .force('x', forceX<Node>(0).strength(CENTRE_PULL))
    .force('y', forceY<Node>(0).strength(CENTRE_PULL))
    .stop();
  // Run to rest (same number of steps d3 would animate).
  const steps = Math.ceil(Math.log(simulation.alphaMin()) / Math.log(1 - simulation.alphaDecay()));
  simulation.tick(steps);

  return { simulation, nodes: new Map(nodes.map((n) => [n.id, n])) };
}

/** Positions for the nodes of `elements`, at rest. */
export function forcePositions(elements: ElementDefinition[]): Record<string, { x: number; y: number }> {
  return positionsOf(restingForces(elements));
}

export function positionsOf(forces: Forces): Record<string, { x: number; y: number }> {
  return Object.fromEntries([...forces.nodes].map(([id, n]) => [id, { x: n.x ?? 0, y: n.y ?? 0 }]));
}

/** Pins `id` at (x, y), e.g. under the pointer while it is dragged. */
export function pin(forces: Forces, id: string, x: number, y: number) {
  const node = forces.nodes.get(id);
  if (!node) return;
  node.fx = x;
  node.fy = y;
}

/** A drag started: keep the forces warm so the other nodes follow. `restart` is false in tests (they tick by hand). */
export function wake(forces: Forces, restart = true) {
  forces.simulation.alphaTarget(DRAG_HEAT);
  if (restart) forces.simulation.restart();
}

/** The drag ended: let `id` go and let the forces cool down; d3 stops the simulation once it is at rest. */
export function rest(forces: Forces, id: string) {
  const node = forces.nodes.get(id);
  if (node) node.fx = node.fy = null;
  forces.simulation.alphaTarget(0);
}

/** Cytoscape layout: the positions at rest (fitting is done by the canvas). */
export function layoutOptions(forces: Forces): LayoutOptions {
  const positions = positionsOf(forces);
  return { name: 'preset', positions: (node: cytoscape.NodeSingular) => positions[node.id()], fit: false, animate: false } as LayoutOptions;
}
