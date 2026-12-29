import { nodeAtLine, type CommentThread, type LoadedSource, type OntologyModel } from '@/api';

export { nodeAtLine };

/**
 * Issues → nodes (the reverse of `issueReference`): each issue's anchor is resolved against the
 * file version on screen (its RDF document).
 *
 *  1. by id — the anchored node (IRI, or anonymous node id) still has triples in the file;
 *  2. by line — the id is gone (renamed, or an unstable blank-node id) but the issue was written
 *     against this very commit, so its line still points at the same statement block.
 *
 * Issues about other files, or whose node no longer exists in another version, are left out.
 */
export function indexIssues(threads: CommentThread[], model: OntologyModel, source: LoadedSource): Map<string, CommentThread[]> {
  const index = new Map<string, CommentThread[]>();
  for (const thread of threads) {
    const anchor = thread.anchor;
    if (!anchor || anchor.filePath !== source.path) continue;
    let nodeId = anchor.entityIri && hasNode(model, anchor.entityIri) ? anchor.entityIri : null;
    if (!nodeId && anchor.lineStart && source.commit && anchor.ref === source.commit) nodeId = nodeAtLine(model, anchor.lineStart);
    if (!nodeId) continue;
    const list = index.get(nodeId);
    if (list) list.push(thread);
    else index.set(nodeId, [thread]);
  }
  return index;
}

/** A node of this file version: one with triples about it. */
const hasNode = (model: OntologyModel, id: string) => !!model.document.nodes[id]?.triples.length;

/** The issue text without the "> **Reference:** …" line the form puts first (the panel already shows the node). */
export function stripReference(body: string): string {
  return body.replace(/^> \*\*Reference:\*\*[^\n]*\n*/, '').trim();
}
