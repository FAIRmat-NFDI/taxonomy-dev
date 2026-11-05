# FAIRTaxonomy backend (FastAPI)

Login wrapper, GitHub proxy and the published vocabulary (`/vocab`). In the image it also serves the built web app.

```
app/
├── main.py      routes: /health, /auth, /github, /vocab, the web app
├── config.py    env → config (the only reader of os.environ)
├── tokens.py    session JWTs + sealed (encrypted) blobs
├── github.py    GitHub login (OAuth + PKCE), GitHub App tokens, proxy (allow-list + attribution)
├── vocab.py     published vocabulary: load, reload, axioms per term, Turtle / JSON-LD / N-Triples / RDF/XML (rdflib)
└── shell.py     the web app's index.html with the runtime config
tests/           pytest against a simulated GitHub
```

## Run

```bash
cd backend/core
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env          # fill SESSION_SECRET, GITHUB_* (first time)
uvicorn app.main:create_app --factory --reload --port 4000    # http://localhost:4000
pytest                        # tests
```

## API

| Method & path | Purpose |
| --- | --- |
| `GET /health` | Liveness / readiness |
| `GET /auth/providers` | Logins on offer |
| `GET /auth/github/login?returnTo=…` → `GET /auth/github/callback` | GitHub login (redirects back to `returnTo#handoff=…`) |
| `POST /auth/session` `{ handoff }` | Hand-off → session JSON |
| `GET /auth/me` (Bearer) | Current session |
| `* /github/<GitHub REST path>` (Bearer) | GitHub API for the user (allow-listed routes, repositories in `GITHUB_PROXY_REPOS`) |
| `GET /vocab`, `/vocab/<term>` | Vocabulary: HTML for browsers; `text/turtle`, `application/ld+json`, `application/n-triples`, `application/rdf+xml` (or `.ttl` `.jsonld` `.nt` `.owl`) |
| `GET /vocab/_status`, `POST /vocab/_reload` | What is published; GitHub webhook → reload |

GitHub logins keep the user's GitHub token on the server, sealed inside the session token; a renewed session comes
back in the `X-Session-Token` header. NOMAD Keycloak and Helmholtz ID logins are **not available yet**
(`/auth/password` and `/auth/register` answer 501).

With `APP_ENV=production` the server refuses to start without a ≥ 32-character `SESSION_SECRET`. Sessions are
stateless (signed / sealed tokens), so several replicas work.
