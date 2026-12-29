# FAIRTaxonomy app

React app (Vite · TypeScript · MUI · Redux Toolkit · TanStack Query · React Router · N3.js), served by the core API from the same image (Helm chart `charts/fairtaxonomy`).
It makes plain `fetch` calls and uses no SDKs.

## Structure (MVC-style)

```
src/
├── api/          MODEL       plain TypeScript, no React
│   ├── http.ts               the one fetch wrapper (target = base URL + token)
│   ├── session.ts            current session + browser storage (tokens never go to Redux)
│   ├── auth.ts               all logins via the backend (+ personal-token fallback)
│   ├── github/               client.ts (routes calls by session mode) · repository.ts · issues.ts
│   ├── access.ts             who may read a branch, and how (anonymous / authenticated / login required)
│   ├── ontology.ts           probe branch → read TTL → parse
│   └── rdf/                  parser.ts + sparqlStore.ts (the RDF adaptor) · lines.ts (the reverse lookup) · graph.ts (raw rows → nodes and links) · engine.ts + worker
├── store/        CONTROLLER  Redux: auth, source (branch), ontology (access + node model)
├── hooks/        CONTROLLER  useAuth, useLoginOptions, useOntology (loader, selection in ?node=)
├── components/   VIEW        layout/ · auth/ (sign-in dialog) · doc/ (panes, overview tree) · common/
├── pages/        VIEW        DocPage · GraphPage · AuthCallbackPage · NotFound · RouteError
├── routes/ · theme/ · assets/ · lib/ · config.ts · App.tsx · main.tsx
```

## One GitHub code path for every login

Every GitHub call goes through `api/github/client.ts`. The path and JSON payload are the same for all users;
only the target changes:

| Session | Base URL | Credentials |
| --- | --- | --- |
| signed out | `https://api.github.com` | none |
| signed in | `${VITE_API_BASE_URL}/github` | the backend's HttpOnly session cookie |

The app never holds a token: JavaScript can't read the session cookie, and the GitHub token stays on the backend.
Only a non-secret hint (`localStorage["tp.signedIn"]`) remembers that a reload should ask `/auth/me`.

For example, `issuesApi.createThread()` posts `POST /repos/{owner}/{repo}/issues` with `{ title, body }` either way.
The backend uses the user's own GitHub token, or the GitHub App with an attribution line for non-GitHub logins.

## Loading the ontology

`AppLayout` loads `VITE_ONTOLOGY_PATH` (default `main.ttl`, repository root) for the selected branch whenever the
branch or the signed-in user changes:

1. **Probe** `GET /repos/{owner}/{repo}/branches/{branch}` without a token: public or not, protected or not, head commit.
2. **Decide** (`api/access.ts`):

   | Repository | Branch | Signed out | Signed in |
   | --- | --- | --- | --- |
   | public | unprotected | read anonymously, comments off | read anonymously, comments on |
   | public | protected | login required ¹ | GitHub API / backend proxy |
   | private | – | login required | GitHub API / backend proxy |

   ¹ App policy, not a GitHub rule (GitHub branch protection only restricts writes). Set `VITE_PROTECTED_BRANCHES_PUBLIC=true`
   to treat protected branches like unprotected ones.
3. **Read** anonymously from `raw.githubusercontent.com/{owner}/{repo}/{commit}/{path}` (pinned to the commit, no API
   rate limit), otherwise through the usual GitHub path for the session.
4. **Load** in the SPARQL Web Worker (the RDF adaptor): N3.js reads the Turtle with source positions, and Oxigraph
   stores every triple in the default graph and again in the named graph of where it is written
   (`urn:line:<line>#<block>`). One query reads those graphs back: the model (every written triple and its place,
   plain JSON in Redux, `state.ontology.model`) that node pages, issues and the Turtle tab look lines up in, by exact
   term. No vocabulary is read here: nodes, links, kinds, names, the tree's groups and the counts are rows of the
   view's SPARQL (see `src/api/presets/README.md`).

The selected node is in the URL (`/doc?node=<IRI or blank-node id>`), so links and the back button work, and the
Overview tree in the mobile drawer and the desktop column stay in sync without shared state. So is the view: its
base (`?view=taxonomy`) and the filters that add to it (`?with=representation,signal`). The Filters dialog (account
menu, graph legends) chooses them and the facets (e.g. deprecated things, the language): they narrow the rows the view's queries already gave, for every widget at once, and are kept
in a cookie (`src/api/rdf/facets.ts`).

## Scripts

`npm run dev` · `npm run build` · `npm run lint` · `npm test`
