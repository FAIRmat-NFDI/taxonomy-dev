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
pyproject.toml   dependencies (uv); uv.lock pins them
```

## Run (uv)

```bash
cd backend/core
uv sync                       # creates .venv from uv.lock (Python 3.12, see .python-version)
cp .env.example .env          # first time: fill SESSION_SECRET, GITHUB_*
uv run uvicorn app.main:create_app --factory --reload --port 4000    # http://localhost:4000
uv run pytest                 # tests
uv add <package>              # new dependency (updates pyproject.toml + uv.lock)
```

## API

| Method & path | Purpose |
| --- | --- |
| `GET /health`, `GET /ready` | Liveness; readiness (503 until `/vocab` is loaded) |
| `GET /auth/providers` | Logins on offer |
| `GET /auth/github/login?returnTo=…&binding=…` → `GET /auth/github/callback` | GitHub login (redirects back to `returnTo#handoff=…`) |
| `POST /auth/session` `{ handoff, verifier }` | Hand-off → session JSON (once; only with the tab's verifier) |
| `GET /auth/me` (Bearer) | Current session |
| `* /github/<GitHub REST path>` (Bearer) | GitHub API for the user (allow-listed routes, repositories in `GITHUB_PROXY_REPOS`) |
| `GET /vocab`, `/vocab/<term>` | Vocabulary: HTML for browsers; `text/turtle`, `application/ld+json`, `application/n-triples`, `application/rdf+xml` (or `.ttl` `.jsonld` `.nt` `.owl`) |
| `GET /vocab/_status`, `POST /vocab/_reload` | What is published; GitHub webhook → reload |

GitHub logins keep the user's GitHub token on the server, sealed inside the session token; a renewed session comes
back in the `X-Session-Token` header. NOMAD Keycloak and Helmholtz ID logins are **not available yet**
(`/auth/password` and `/auth/register` answer 501).

## Security

| Protection | How |
| --- | --- |
| Login hand-off | Single use, 60 s, bound to the tab that started the login (PKCE-style: the tab keeps a random verifier, `/login` gets its SHA-256 as `binding`, `/auth/session` needs the verifier). A shared or leaked `#handoff=…` link is useless in another browser. |
| Login CSRF | OAuth `state` + PKCE in an HttpOnly, SameSite=Lax cookie; `returnTo` only on `FRONTEND_ORIGINS` |
| Tokens | GitHub tokens never reach the browser (sealed in the session); sealed data is bound to its purpose |
| Request bodies | 413 above 64 KiB (`/github/*` 1 MiB, webhook 2 MiB), checked while the body streams in |
| Responses | `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, COOP; HSTS on https; `/auth/*` is `no-store` |
| Webhook | HMAC-SHA256 signature, constant-time compare |

Single use is tracked per process; with several replicas the tab binding still applies everywhere.

With `APP_ENV=production` the server refuses to start without a ≥ 32-character `SESSION_SECRET`. Sessions are
stateless (signed / sealed tokens), so several replicas work.
