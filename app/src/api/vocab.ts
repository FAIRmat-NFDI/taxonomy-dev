import { config } from '@/config';
import { request } from './http';
import { fileVersion, type LoadedSource, type OntologyLoadResult } from './ontology';
import { modelFromTurtle } from './rdf/engine';

/** What the backend's /vocab serves (GET /vocab/_status). */
export interface VocabStatus {
  ready: boolean;
  baseIri?: string;
  ontology?: string;
  source?: { repo?: string; ref?: string; path?: string; file?: string };
  etag?: string;
  loadedAt?: string;
  error?: string | null;
}

const backend = { baseUrl: config.apiBaseUrl };

/** URL of a term's page or machine-readable file on the backend (`ext` = ttl | jsonld | nt | owl). */
export const vocabUrl = (local?: string, ext?: string) =>
  `${config.apiBaseUrl}/vocab${local ? `/${encodeURIComponent(local)}` : ''}${ext ? (local ? `.${ext}` : `.${ext}`) : ''}`;

/**
 * The published vocabulary: exactly the version the backend serves at /vocab (not a branch on GitHub),
 * read-only and without sign-in. Same model as /doc, so the same views render it.
 */
export async function loadVocabulary(): Promise<Extract<OntologyLoadResult, { status: 'ready' }> & { baseIri: string }> {
  const status = await request<VocabStatus>(backend, 'GET', '/vocab/_status');
  const text = await request<string>({ ...backend, headers: { Accept: 'text/turtle' } }, 'GET', '/vocab.ttl');
  const [owner = config.source.owner, repo = config.source.repo] = (status.source?.repo ?? '').split('/').filter(Boolean);
  const source: LoadedSource = {
    owner,
    repo,
    branch: status.source?.ref ?? config.source.branch,
    path: status.source?.path ?? config.source.path,
    commit: null,
  };
  const model = await modelFromTurtle(text, fileVersion(source));
  return {
    status: 'ready',
    source,
    access: { read: 'anonymous', canComment: false, reason: 'published-vocabulary' },
    model,
    text,
    baseIri: status.baseIri ?? '',
  };
}
