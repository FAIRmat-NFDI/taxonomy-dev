/** Data shapes shared by the api layer, the store and the UI. Plain, serializable objects only. */
import type { RdfDocument } from './rdf/document';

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

// ── RDF ─────────────────────────────────────────────────────────────────────
export interface NamedNode {
  termType: 'NamedNode';
  value: string;
}
export interface BlankNode {
  termType: 'BlankNode';
  value: string;
}
export interface Literal {
  termType: 'Literal';
  value: string;
  language?: string;
  datatype?: string;
}
export type Subject = NamedNode | BlankNode;
export type ObjectTerm = NamedNode | BlankNode | Literal;

export interface Triple {
  subject: Subject;
  predicate: NamedNode;
  object: ObjectTerm;
  /** Named graph; undefined = default graph. */
  graph?: string;
}

/** prefix → namespace IRI */
export type PrefixMap = Record<string, string>;

/** 1-based, inclusive line range in the source file. */
export interface LineSpan {
  start: number;
  end: number;
}

/** A triple plus where it came from in the Turtle source. */
export interface LocatedTriple extends Triple {
  /** Line on which the triple was completed (usually the object's line). */
  line: number;
  /** Index into `ParsedOntology.statements` — the top-level statement it belongs to. */
  statement: number;
}

export interface ParsedOntology {
  triples: LocatedTriple[];
  prefixes: PrefixMap;
  /** Top-level Turtle statements (`subject … .`), in file order. */
  statements: LineSpan[];
  lineCount: number;
}

// ── The loaded ontology ─────────────────────────────────────────────────────
/** A value as the UI shows it: an IRI, a literal, an anonymous node, or an RDF list. */
export type NodeValue =
  | { type: 'iri'; iri: string }
  | { type: 'literal'; value: string; language?: string; datatype?: string }
  | { type: 'expression'; id: string }
  | { type: 'list'; items: NodeValue[] };

/** The loaded file as plain RDF, built once per file version (in a Web Worker) and kept in Redux. */
export interface OntologyModel {
  /** Triples, lines and incoming links per node: what the generic core reads. */
  document: RdfDocument;
  prefixes: PrefixMap;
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
