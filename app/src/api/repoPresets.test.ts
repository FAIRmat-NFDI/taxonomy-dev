import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from './errors';
import type { LoadedSource } from './ontology';

// The ontology repository, mocked: its file list and texts (one listing request, then each file).
const repoFiles: Record<string, string> = {};
const calls: string[] = [];
vi.mock('./github/repository', () => ({
  listTree: vi.fn(async (ref: string) => {
    calls.push(`tree ${ref}`);
    if (ref === 'gone') throw new AppError('NOT_FOUND', 'Not found');
    if (ref === 'limited') throw new AppError('RATE_LIMITED', 'Rate limit reached');
    return Object.entries(repoFiles).map(([path, text]) => ({ path, size: text.length }));
  }),
  getPublicFile: vi.fn(async (path: string, commit: string) => {
    calls.push(`raw ${commit} ${path}`);
    return { path, content: repoFiles[path]!, ref: 'main', commit };
  }),
  getFile: vi.fn(async (path: string, ref: string) => {
    calls.push(`api ${ref} ${path}`);
    return { path, content: repoFiles[path]!, ref };
  }),
}));

const { loadPresetsFor, MAX_PRESET_FILE } = await import('./presets');

const source = (commit: string | null = 'c0ffee', path = 'main.ttl'): LoadedSource => ({ owner: 'o', repo: 'r', branch: 'main', path, commit });
const SIGNAL = '# Each property\'s signal\nPREFIX ex: <https://example.org/>\nCONSTRUCT { ?p ex:signal ?s } WHERE { ?p ex:signal ?s }\n';

beforeEach(() => {
  for (const k of Object.keys(repoFiles)) delete repoFiles[k];
  calls.length = 0;
});

const ids = (set: { bases: Array<{ id: string }>; filters: Array<{ id: string }> }) => [...set.bases.map((b) => b.id), '|', ...set.filters.map((f) => f.id)];

describe('loadPresetsFor: the ontology repository\'s presets/ (resolved before the app\'s files), else the app\'s', () => {
  it('no presets/ folder: the app\'s bases and filters, no warning', async () => {
    repoFiles['main.ttl'] = '';
    const set = await loadPresetsFor(source(), 'anonymous', false);
    expect(ids(set)).toEqual(['owl', 'taxonomy', 'rdf', '|', 'no-deprecated', 'representation', 'signal', 'only-signal']);
    expect(set.warning).toBeNull();
    expect(calls).toEqual(['tree c0ffee']); // nothing else read
  });

  it('VITE_USE_DEFAULT_PRESET=true: the app\'s own only, the repository is not read', async () => {
    repoFiles['presets/nomad-signal.rq'] = SIGNAL;
    const set = await loadPresetsFor(source(), 'anonymous', true);
    expect(ids(set)).toEqual(['owl', 'taxonomy', 'rdf', '|', 'no-deprecated', 'representation', 'signal', 'only-signal']);
    expect(calls).toEqual([]);
  });

  it('a lone .rq (no views file) is a filter of the default base: title from the file name, description from its first comment', async () => {
    repoFiles['main.ttl'] = '';
    repoFiles['presets/nomad-signal.rq'] = SIGNAL;
    repoFiles['presets/notes.md'] = 'not a preset file';
    const set = await loadPresetsFor(source(), 'anonymous', false);
    const filter = set.filters.find((p) => p.id === 'nomad-signal')!;
    expect([filter.title, filter.description, filter.requires, filter.rules]).toEqual(['nomad signal', 'Each property\'s signal', ['owl'], [SIGNAL]]);
    expect(set.warning).toBeNull();
    expect(calls).toEqual(['tree c0ffee', 'raw c0ffee presets/nomad-signal.rq']); // anonymous: pinned to the commit
  });

  it('presets/ next to the ontology file; signed in: through the API (backend) at the same commit', async () => {
    repoFiles['onto/main.ttl'] = '';
    repoFiles['onto/presets/filters/x.rq'] = SIGNAL;
    repoFiles['presets/elsewhere.rq'] = SIGNAL;
    const set = await loadPresetsFor(source('c0ffee', 'onto/main.ttl'), 'authenticated', false);
    expect(set.filters.map((p) => p.id)).toContain('x');
    expect(set.filters.map((p) => p.id)).not.toContain('elsewhere');
    expect(calls).toEqual(['tree c0ffee', 'api c0ffee onto/presets/filters/x.rq']);
  });

  it('views/*.json replace an entry by id and add new ones, also with the app\'s queries; its style/*.css apply', async () => {
    repoFiles['presets/views/mine.json'] = JSON.stringify({
      bases: [{ id: 'taxonomy', title: 'Our tree', graph: ['base/taxonomy/taxonomy.rq', 'filters/signal.rq'] }],
      filters: [{ id: 'signals', title: 'Signals', graph: ['filters/signal.rq'], requires: ['owl'] }],
    });
    repoFiles['presets/filters/signal.rq'] = SIGNAL;
    repoFiles['presets/style/ours.css'] = 'node[kind = "owl:Class"] { background-color: #123456 }';
    const set = await loadPresetsFor(source(), 'anonymous', false);
    expect(set.bases.map((p) => `${p.id}:${p.title}`)).toEqual(['owl:OWL', 'taxonomy:Our tree', 'rdf:RDF']);
    expect(set.filters.map((p) => p.id)).toEqual(['no-deprecated', 'representation', 'signal', 'only-signal', 'signals']);
    expect(set.bases[1]!.rules[1]).toBe(SIGNAL);
    expect(set.base.style.legend.nodes['owl:Class']).toEqual({ color: '#FFCC07', shape: 'ellipse' }); // owl.css comes after ours.css
    expect(set.base.style.rules[0]!.style['background-color']).toBe('#123456');
    expect(set.warning).toBeNull();
  });

  it('a repository query replaces the app\'s query of the same path', async () => {
    repoFiles['presets/base/owl/labels.rq'] = SIGNAL;
    const set = await loadPresetsFor(source(), 'anonymous', false);
    expect(set.base.rules).toContain(SIGNAL);
    expect(set.filters.map((p) => p.id)).not.toContain('labels'); // named by a base: not a lone query
  });

  it('SERVICE is refused: a lone query is skipped, an entry\'s query drops the repository\'s files (the app\'s stand)', async () => {
    const service = 'CONSTRUCT { ?s ?p ?o } WHERE { SERVICE <https://evil.example/> { ?s ?p ?o } }';
    repoFiles['presets/remote.rq'] = service;
    repoFiles['presets/fine.rq'] = SIGNAL;
    let set = await loadPresetsFor(source(), 'anonymous', false);
    expect(set.filters.map((p) => p.id)).toEqual(['no-deprecated', 'representation', 'signal', 'only-signal', 'fine']);
    expect(set.warning).toMatch(/^presets\/remote\.rq: .*SERVICE/);

    delete repoFiles['presets/remote.rq'];
    repoFiles['presets/views/v.json'] = JSON.stringify({ filters: [{ id: 'v', title: 'V', graph: ['filters/remote.rq'] }] });
    repoFiles['presets/filters/remote.rq'] = service;
    repoFiles['presets/style/s.css'] = 'node { background-color: #000000 }';
    set = await loadPresetsFor(source(), 'anonymous', false);
    expect(set.filters.map((p) => p.id)).toEqual(['no-deprecated', 'representation', 'signal', 'only-signal']);
    expect(set.base.style.rules.some((r) => r.style['background-color'] === '#000000')).toBe(false);
    expect(set.warning).toMatch(/presets are not used: presets\/views\/v\.json: v: presets\/filters\/remote\.rq: .*SERVICE/);
  });

  it('too large files are skipped; a listing that fails is a warning; anonymous without a commit reads nothing', async () => {
    repoFiles['presets/big.rq'] = `# big\n${'x'.repeat(MAX_PRESET_FILE)}`;
    let set = await loadPresetsFor(source(), 'anonymous', false);
    expect(set.warning).toMatch(/presets\/big\.rq: larger than 256 KB/);
    expect(calls).toEqual(['tree c0ffee']);

    set = await loadPresetsFor(source('limited'), 'anonymous', false);
    expect(set.warning).toMatch(/presets\/ could not be listed: Rate limit/);
    expect((await loadPresetsFor(source('gone'), 'anonymous', false)).warning).toBeNull();

    calls.length = 0;
    set = await loadPresetsFor(source(null), 'anonymous', false);
    expect([set.filters.length, set.warning, calls]).toEqual([4, null, []]);
  });
});
