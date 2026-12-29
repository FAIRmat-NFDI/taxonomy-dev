import { config } from '@/config';
import { decideAccess } from './access';
import { AppError, isAppError } from './errors';
import { getBranchAccess, getFile, getPublicFile } from './github/repository';
import { modelFromTurtle } from './rdf/engine';
import type { AccessDecision, BranchAccess, OntologyModel } from './types';

export interface LoadedSource {
  owner: string;
  repo: string;
  branch: string;
  path: string;
  /** Commit (anonymous reads) — used for stable "view on GitHub" links. */
  commit: string | null;
}

/** The SPARQL worker's key for one file version (the views' queries use the same one, so the file loads once). */
export const fileVersion = (source: Pick<LoadedSource, 'branch' | 'commit'>) => `${source.branch}@${source.commit ?? ''}`;

export type OntologyLoadResult =
  | { status: 'ready'; source: LoadedSource; access: AccessDecision; model: OntologyModel; text: string }
  | { status: 'login-required'; source: LoadedSource; access: AccessDecision };

/** The probe is anonymous, so GitHub's low anonymous rate limit can block it for signed-in users too. */
async function probeBranch(branch: string, signedIn: boolean): Promise<BranchAccess> {
  try {
    return await getBranchAccess(branch);
  } catch (e) {
    if (!isAppError(e) || e.code !== 'RATE_LIMITED') throw e;
    // Signed in: read with the user's own login (through the backend), as for a private repository.
    if (signedIn) return { branch, visibility: 'restricted', protected: false, commit: null };
    throw new AppError(
      'RATE_LIMITED',
      'GitHub’s hourly limit for visitors who are not signed in is reached (it is shared by everyone on your network). Log in with GitHub to continue, or try again later.',
      e,
    );
  }
}

/**
 * Loads the ontology of a branch for the current user:
 *  1. probe the branch anonymously (public? protected? head commit)
 *  2. decide the access path (see access.ts)
 *  3. read the TTL — raw.githubusercontent.com when anonymous, GitHub API / backend proxy when signed in
 *  4. parse into the RDF document in a Web Worker
 */
export async function loadOntology({ branch, signedIn, path = config.source.path }: { branch: string; signedIn: boolean; path?: string }): Promise<OntologyLoadResult> {
  const probe = await probeBranch(branch, signedIn);
  const access = decideAccess(probe, signedIn, config.access);
  const source: LoadedSource = { owner: config.source.owner, repo: config.source.repo, branch, path, commit: probe.commit };

  if (access.read === 'login-required') return { status: 'login-required', source, access };

  const file = access.read === 'anonymous' && probe.commit ? await getPublicFile(path, probe.commit, branch) : await getFile(path, branch);
  const loaded = { ...source, commit: file.commit ?? source.commit };
  const model = await modelFromTurtle(file.content, fileVersion(loaded));
  return { status: 'ready', source: loaded, access, model, text: file.content };
}
