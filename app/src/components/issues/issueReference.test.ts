import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { LoadedSource } from '@/api';
import { runView } from '@/api/rdf/runView.testing';

vi.mock('@/config', () => ({ config: { githubWebUrl: 'https://github.com' } }));
const { issueReference } = await import('./issueReference');

const NS = 'https://example.org/fairmat/playground#';
const source: LoadedSource = { owner: 'FAIRmat-NFDI', repo: 'fairmat-taxonomy-v2', branch: 'main', path: 'main.ttl', commit: 'abc1234def' };
let view: Awaited<ReturnType<typeof runView>>;

beforeAll(async () => {
  view = await runView(readFileSync(new URL('../../../../samples/example-main.ttl', import.meta.url), 'utf8'));
});

describe('issueReference', () => {
  it('anchors a class at its first statement block, pinned to the commit', () => {
    const ref = issueReference(source, view.facts(`${NS}Sample`))!;
    expect(ref.anchor).toEqual({ filePath: 'main.ttl', entityIri: `${NS}Sample`, lineStart: 103, lineEnd: 108, ref: 'abc1234def' });
    expect(ref.markdown).toContain('[`main.ttl` L103–L108](https://github.com/FAIRmat-NFDI/fairmat-taxonomy-v2/blob/abc1234def/main.ttl#L103-L108)');
    expect(ref.markdown).toContain(`class [sample](${NS}Sample)`);
    expect(ref.markdown).toContain(`(+${ref.spans.length - 1} more)`);
    expect(ref.spans.length).toBeGreaterThan(1);
  });

  it('the ontology itself (the view\'s ontology query), with its title', () => {
    expect(view.ontology?.id).toBe('https://example.org/fairmat/playground');
    expect(issueReference(source, view.facts(view.ontology!.id), view.ontology)).toMatchObject({ kind: 'Ontology', label: 'Taxonomy Playground showcase' });
    expect(issueReference(source, null)).toBeNull();
  });

  it('references anonymous nodes by their name and lines (a general class axiom)', () => {
    const gci = view.model.document.nodes[Object.keys(view.model.document.nodes).find((id) => view.facts(id)?.spans[0]?.start === 227)!]!;
    const id = Object.keys(view.model.document.nodes).find((k) => view.model.document.nodes[k] === gci)!;
    const ref = issueReference(source, view.facts(id))!;
    expect(ref.iri).toBeUndefined();
    expect(ref.anchor).toMatchObject({ entityIri: id, lineStart: 227, lineEnd: 229 });
  });
});
