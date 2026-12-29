/** Data shapes shared by the api layer, the store and the UI. Plain, serializable objects only. */
import type { FileTriple } from './rdf/lines';

// ── User & session ──────────────────────────────────────────────────────────
export interface AuthUser {
  id?: string;
  login: string;
  name?: string;
  email?: string;
  avatarUrl?: string;
  /** e.g. "GitHub", "Helmholtz ID", "Email & password" */
  providerLabel?: string;
}

/** How GitHub is reached for a signed-in user: through the backend (<API>/github, same paths as GitHub). */
export type SessionMode = 'proxy';

/** The signed-in session as the backend describes it. No token: the session is an HttpOnly cookie. */
export interface Session {
  mode: SessionMode;
  provider: string;
  providerLabel: string;
  user: AuthUser;
  /** Epoch ms. */
  expiresAt?: number;
}

/** What the UI/Redux sees. */
export type SessionInfo = Pick<Session, 'mode' | 'provider' | 'providerLabel' | 'user'>;

export interface LoginProvider {
  id: string;
  label: string;
  type: 'github' | 'oidc';
  mode: SessionMode;
  showButton: boolean;
}

/** What the backend offers (GET /auth/providers). `available: false` = backend unreachable. */
export interface NewAccount {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

export interface LoginOptions {
  available: boolean;
  providers: LoginProvider[];
  password: { provider: string; label: string } | null;
  /** Account creation from the web app's form (null = off). */
  registration: { provider: string; label: string } | null;
  proxy: { enabled: boolean };
}

// ── Repository access ───────────────────────────────────────────────────────
/** Whether the repository can be read without signing in. */
export type RepoVisibility = 'public' | 'restricted';

/** What an anonymous request to GitHub reveals about a branch. */
export interface BranchAccess {
  branch: string;
  visibility: RepoVisibility;
  /** GitHub branch protection (from the branches API). */
  protected: boolean;
  /** Head commit of the branch; null when the repository is not publicly readable. */
  commit: string | null;
}

export type ReadMode = 'anonymous' | 'authenticated';

/** How the ontology is read for the current user, and whether commenting is possible. */
export interface AccessDecision {
  read: ReadMode | 'login-required';
  canComment: boolean;
  reason: 'public-branch' | 'protected-branch' | 'restricted-repository' | 'published-vocabulary';
}

// ── Repository files ────────────────────────────────────────────────────────
export interface OntologyFile {
  path: string;
  content: string;
  /** Branch or tag the file was requested for. */
  ref: string;
  /** Commit the content belongs to (anonymous reads always pin one). */
  commit?: string;
  /** Blob SHA (authenticated reads via the contents API). */
  sha?: string;
}

export interface OntologyFileRef {
  path: string;
  name: string;
  sha: string;
}

// ── The loaded ontology ─────────────────────────────────────────────────────
export interface LineSpan {
  start: number;
  end: number;
}

/** A value shown on a node page: a literal (with its language), an anonymous node, or an IRI. */
export type NodeValue = { type: 'iri'; iri: string } | { type: 'literal'; value: string; language?: string } | { type: 'expression'; id: string };

/** The loaded file: every written triple and where (from the store's line graphs, see rdf/lines.ts). Plain JSON. */
export interface OntologyModel {
  triples: FileTriple[];
  lineCount: number;
}

// ── Comments (GitHub Issues) ────────────────────────────────────────────────
export interface CommentAnchor {
  filePath: string;
  entityIri?: string;
  lineStart?: number;
  lineEnd?: number;
  ref?: string;
}

export interface CommentThread {
  id: number;
  title: string;
  body: string;
  /** GitHub login (the user id shown in the UI). */
  author: string;
  authorAvatarUrl?: string;
  authorUrl?: string;
  state: 'open' | 'closed';
  url: string;
  createdAt: string;
  /** Number of comments on the issue. */
  comments: number;
  anchor: CommentAnchor | null;
}

/** A comment on an issue (GitHub issue comment). */
export interface IssueComment {
  id: number;
  /** GitHub login. */
  author: string;
  authorAvatarUrl?: string;
  authorUrl?: string;
  body: string;
  createdAt: string;
  url: string;
}
