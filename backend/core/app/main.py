"""FAIRTaxonomy backend (FastAPI).

  /health, /ready            liveness; readiness (503 until /vocab is loaded)
  /auth/*                    login (GitHub; NOMAD Keycloak and Helmholtz ID are not available yet)
                             hand-offs are single-use and bound to the browser tab that started the login
  /github/*                  GitHub REST API on behalf of the signed-in user (allow-listed)
  /vocab, /vocab/<term>      the published vocabulary (public; HTML or RDF by Accept header / extension)
  everything else (GET)      the web app, when STATIC_DIR is set (the image)

Run:  uvicorn app.main:create_app --factory --host 0.0.0.0 --port 4000"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import html
import json
import logging
import os
import re
import secrets
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlencode, urlsplit

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .config import Config, load_config
from .errors import ApiError
from .github import GitHubApp, GitHubOAuth, GitHubProxy
from .shell import AppShell
from .tokens import GITHUB_TOKEN, HANDOFF, OAUTH_STATE, TokenService
from .vocab import FORMATS, VocabService

log = logging.getLogger("fairtaxonomy")

STATE_COOKIE = "tp_oauth"
STATE_TTL_SECONDS = 10 * 60
HANDOFF_TTL_SECONDS = 60
# Browser binding (PKCE-style): the tab keeps a random verifier, /login gets base64url(sha256(verifier))
BINDING = re.compile(r"^[A-Za-z0-9_-]{43}$")
VERIFIER = re.compile(r"^[A-Za-z0-9_-]{43,128}$")
# Request body limits (bytes): checked while the body streams in, before anything parses it
BODY_LIMIT = 64 * 1024
BODY_LIMITS = {"/github/": 1024 * 1024, "/vocab/_reload": 2 * 1024 * 1024}  # issue texts; GitHub push payloads
SESSION_COOKIE = "tp_session"  # HttpOnly; "__Host-tp_session" on https. JavaScript never sees the session token.
UNSAFE_METHODS = ("POST", "PATCH", "PUT", "DELETE")  # cookie-authenticated → Origin must be ours (CSRF)
# GitHub response headers passed through the proxy (the app reads the rate limit; pagination uses Link)
PASS_HEADERS = ("x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset", "x-ratelimit-used", "x-ratelimit-resource", "link", "retry-after")
RENEW_SECONDS = 60  # renew a GitHub token this long before it expires

# /vocab content negotiation
NEGOTIABLE = ["text/html", "text/turtle", "application/ld+json", "application/n-triples", "application/rdf+xml", "application/json"]
FROM_TYPE = {
    "text/html": "html",
    "text/turtle": "ttl",
    "application/ld+json": "jsonld",
    "application/json": "jsonld",
    "application/n-triples": "nt",
    "application/rdf+xml": "owl",
}
ALIASES = {"rdf": "owl", "xml": "owl"}  # .rdf is the generic RDF/XML extension, .owl the usual one for ontologies


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def best_type(accept: str | None, offered: list[str]) -> str | None:
    """The offered media type the client prefers: the q of the most specific matching range decides,
    ties go to the order offered. No Accept header = the first offered."""
    if not accept:
        return offered[0]
    ranges: list[tuple[str, float]] = []
    for part in accept.split(","):
        media, *params = [b.strip() for b in part.split(";")]
        q = 1.0
        for param in params:
            if param.startswith("q="):
                try:
                    q = float(param[2:])
                except ValueError:
                    q = 0.0
        ranges.append((media.lower(), q))

    def quality(t: str) -> float:
        specificity, q = -1, 0.0
        for media, mq in ranges:
            spec = 2 if media == t else 1 if media == f"{t.split('/')[0]}/*" else 0 if media == "*/*" else -1
            if spec > specificity:
                specificity, q = spec, mq
        return q

    scored = [(quality(t), -i, t) for i, t in enumerate(offered)]
    q, _, t = max(scored)
    return t if q > 0 else None


BRANDING_TYPES = {".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon"}


def branding_file(folder: str, name: str) -> Path | None:
    """An image directly in the branding folder, or None (no folder, other file types, hidden files, ../)."""
    if not folder or not re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*", name) or Path(name).suffix.lower() not in BRANDING_TYPES:
        return None
    root = Path(folder).resolve()
    file = (root / name).resolve()
    return file if file.parent == root and file.is_file() else None


def content_security_policy(config: Config) -> str:
    """Scripts only from this server (no inline, no eval; WebAssembly for the SPARQL engine).
    The app talks to this server and, signed out, to GitHub's API and raw-file host."""
    runtime = config.app_runtime
    github = {config.github.api_url, runtime.get("VITE_GITHUB_API_URL") or "https://api.github.com", runtime.get("VITE_GITHUB_RAW_URL") or "https://raw.githubusercontent.com"}
    return "; ".join(
        [
            "default-src 'self'",
            "script-src 'self' 'wasm-unsafe-eval'",
            "style-src 'self' 'unsafe-inline'",  # MUI / Emotion inject styles at runtime
            "img-src 'self' data: https:",  # avatars, images in issue comments
            "font-src 'self' data:",
            "connect-src 'self' " + " ".join(sorted(github)),
            "worker-src 'self'",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "frame-ancestors 'none'",
        ]
    )


def body_limit(path: str) -> int:
    return next((limit for prefix, limit in BODY_LIMITS.items() if path.startswith(prefix)), BODY_LIMIT)


class BodyLimit:
    """413 for request bodies above the limit: by Content-Length at once, otherwise while the body streams in."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        limit = body_limit(scope["path"])
        declared = dict(scope["headers"]).get(b"content-length")
        if declared is not None and (not declared.isdigit() or int(declared) > limit):
            res = JSONResponse({"error": "body_too_large", "message": f"Request body is larger than {limit} bytes."}, status_code=413)
            return await res(scope, receive, send)
        received = 0

        async def counted() -> Message:
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > limit:
                raise ApiError(413, "body_too_large", f"Request body is larger than {limit} bytes.")
            return message

        await self.app(scope, counted, send)


class SecurityHeaders:
    """Baseline browser protections on every response (a handler or the ingress may already have set them)."""

    def __init__(self, app: ASGIApp, https: bool, csp: str):
        self.app = app
        self.headers = [
            (b"content-security-policy", csp.encode()),
            (b"x-content-type-options", b"nosniff"),
            (b"x-frame-options", b"DENY"),
            (b"referrer-policy", b"strict-origin-when-cross-origin"),
            (b"cross-origin-opener-policy", b"same-origin"),
        ] + ([(b"strict-transport-security", b"max-age=31536000")] if https else [])

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        no_store = scope["path"].startswith("/auth/")  # login results and sessions are never cached

        async def with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                present = {k.lower() for k, _ in headers}
                extra = self.headers + ([(b"cache-control", b"no-store")] if no_store else [])
                headers += [(k, v) for k, v in extra if k not in present]
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, with_headers)


class UsedHandoffs:
    """Hand-off ids already redeemed, until they expire (single use; per process — the browser binding holds everywhere)."""

    def __init__(self) -> None:
        self._until: dict[str, float] = {}

    def claim(self, handoff_id: str, expires_at: float) -> bool:
        now = time.time()
        self._until = {k: t for k, t in self._until.items() if t > now}
        if handoff_id in self._until:
            return False
        self._until[handoff_id] = expires_at
        return True


class Services:
    def __init__(self, config: Config, http: httpx.AsyncClient):
        self.http = http
        self.used_handoffs = UsedHandoffs()
        self.background: set[asyncio.Task[Any]] = set()  # keep references: the loop holds tasks only weakly
        self.tokens = TokenService(config.session_secret, config.session_ttl_seconds)
        self.github_app = GitHubApp(config.github, http)
        self.github_proxy = GitHubProxy(config.github, self.github_app, http)
        self.providers: dict[str, GitHubOAuth] = {}
        if config.github.client_id and config.github.client_secret:
            self.providers["github"] = GitHubOAuth(config.github, http)
        # Not available yet (see backend/iam/README.md): NOMAD Keycloak and Helmholtz ID logins (OIDC).
        self.vocab = VocabService(config.vocab, self.github_app, http)


def create_app(config: Config | None = None, transport: httpx.AsyncBaseTransport | None = None) -> FastAPI:
    """`transport`: tests stand in for GitHub with httpx.MockTransport."""
    if config is None:
        load_dotenv(".env")
        config = load_config()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    http = httpx.AsyncClient(transport=transport, timeout=httpx.Timeout(20, connect=5))
    services = Services(config, http)
    shell = AppShell(config.static_dir) if config.static_dir else None
    vocab_title = f"{config.app_runtime.get('VITE_APP_TITLE') or 'Ontology'} vocabulary"  # browser tab of /vocab pages

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        for w in config.warnings:
            log.warning("[config] %s", w)
        log.info("FAIRTaxonomy backend on %s", config.public_url)
        log.info("  login providers:  %s", ", ".join(services.providers) or "(none configured)")
        log.info("  GitHub proxy:     %s", ", ".join(config.github.proxy_repos) if services.github_app.configured else "(off — no GitHub App key)")
        log.info("  frontend origins: %s", ", ".join(config.frontend_origins))
        v = config.vocab
        log.info("  vocabulary:       %s", v.file or (f"{v.repo}@{v.ref}:{v.path}" if v.repo else "(off)"))
        log.info("  web app:          %s", config.static_dir or "(not served here)")
        if services.vocab.enabled:
            services.vocab.start()
        yield
        services.vocab.stop()
        await http.aclose()

    app = FastAPI(title="FAIRTaxonomy backend", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.services = services
    # Order: CORS (outermost, so 413s carry CORS headers) → security headers → body limit → routes
    app.add_middleware(BodyLimit)
    app.add_middleware(SecurityHeaders, https=config.public_url.startswith("https://"), csp=content_security_policy(config))
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.frontend_origins,
        allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
        allow_headers=["Content-Type", "Accept", "X-GitHub-Api-Version"],
        allow_credentials=True,  # the session cookie (dev: app and backend on different ports)
        expose_headers=["X-RateLimit-Remaining", "X-RateLimit-Reset", "Link", "Retry-After"],
        max_age=600,
    )

    @app.exception_handler(ApiError)
    async def api_error(_req: Request, e: ApiError) -> JSONResponse:
        return JSONResponse({"error": e.code, "message": e.message}, status_code=e.status)

    @app.exception_handler(httpx.HTTPError)
    async def upstream_error(_req: Request, e: httpx.HTTPError) -> JSONResponse:
        log.warning("upstream request failed: %r", e)
        return JSONResponse({"error": "upstream_unreachable", "message": "GitHub could not be reached. Please try again."}, status_code=502)

    @app.exception_handler(StarletteHTTPException)
    async def http_error(req: Request, e: StarletteHTTPException) -> JSONResponse:
        code = "not_found" if e.status_code == 404 else "method_not_allowed" if e.status_code == 405 else "error"
        return JSONResponse({"error": code, "message": f"{req.method} {req.url.path} does not exist."}, status_code=e.status_code)

    async def json_body(req: Request) -> dict[str, Any]:
        raw = await req.body()
        if not raw:
            return {}
        try:
            data = json.loads(raw)
        except ValueError:
            raise ApiError(400, "invalid_json", "Request body is not valid JSON.") from None
        return data if isinstance(data, dict) else {}

    secure_cookie = config.public_url.startswith("https://")
    session_cookie = f"__Host-{SESSION_COOKIE}" if secure_cookie else SESSION_COOKIE
    own_origins = {*config.frontend_origins, "{0.scheme}://{0.netloc}".format(urlsplit(config.public_url)).lower()}

    def check_origin(req: Request) -> None:
        """CSRF: browsers send Origin on every POST/PATCH/…; only our own app may use the session cookie for them."""
        if req.method in UNSAFE_METHODS and (req.headers.get("origin") or "").lower() not in own_origins:
            raise ApiError(403, "bad_origin", "This request must come from the FAIRTaxonomy app.")

    def session_of(req: Request) -> dict[str, Any]:
        token = req.cookies.get(session_cookie)
        if not token:
            raise ApiError(401, "unauthenticated", "Sign in first.")
        check_origin(req)
        return services.tokens.verify_session(token)

    def set_session_cookie(res: Response, token: str, claims: dict[str, Any]) -> None:
        """"Remember me" → persistent until the session expires; otherwise gone when the browser closes."""
        max_age = max(0, claims["exp"] - int(time.time())) if claims.get("remember") else None
        res.set_cookie(session_cookie, token, max_age=max_age, path="/", httponly=True, samesite="lax", secure=secure_cookie)

    def public_session(s: dict[str, Any]) -> dict[str, Any]:
        """What the app may know about the session (no token)."""
        user = {"id": s["sub"], "login": s.get("login"), "name": s.get("name"), "email": s.get("email"), "avatarUrl": s.get("avatarUrl"), "providerLabel": s.get("providerLabel")}
        return {"mode": "proxy", "provider": s.get("provider"), "providerLabel": s.get("providerLabel"), "user": user, "expiresAt": s["exp"] * 1000}

    # ── health ──────────────────────────────────────────────────────────────
    @app.get("/health")
    async def health() -> dict[str, Any]:
        """Liveness: the process answers."""
        return {"ok": True, "vocab": services.vocab.status()["ready"]}

    @app.get("/ready")
    async def ready() -> JSONResponse:
        """Readiness: 503 until /vocab can serve (when it is enabled)."""
        is_ready = not services.vocab.enabled or services.vocab.current is not None
        return JSONResponse({"ready": is_ready}, status_code=200 if is_ready else 503)

    # ── auth ────────────────────────────────────────────────────────────────
    redirect_uri = lambda provider_id: f"{config.public_url}/auth/{provider_id}/callback"  # noqa: E731

    def provider_of(provider_id: str) -> GitHubOAuth:
        provider = services.providers.get(provider_id)
        if not provider:
            raise ApiError(404, "unknown_provider", f'Login provider "{provider_id}" is not configured.')
        return provider

    def check_return_to(value: str | None) -> str:
        """Only known frontend origins may receive a login result (no open redirects)."""
        if value:
            u = urlsplit(value)
            origin = f"{u.scheme}://{u.netloc}".lower()
            if u.scheme in ("http", "https") and origin in config.frontend_origins:
                return f"{origin}{u.path}" + (f"?{u.query}" if u.query else "")
        raise ApiError(400, "invalid_return_to", "returnTo must be a URL on an allowed frontend origin (FRONTEND_ORIGINS).")

    def session_claims(provider: GitHubOAuth, result: dict[str, Any]) -> dict[str, Any]:
        """Session claims. The user's GitHub token stays server-side, sealed inside them."""
        user = result["user"]
        tokens = services.tokens
        gh = tokens.seal({k: result.get(k) for k in ("accessToken", "refreshToken", "expiresAt")}, tokens.session_ttl_seconds, GITHUB_TOKEN)
        return (
            {
                "sub": f"{provider.id}:{user['id']}",
                "provider": provider.id,
                "providerLabel": provider.label,
                "login": user.get("login"),
                "name": user.get("name"),
                "email": user.get("email"),
                "avatarUrl": user.get("avatarUrl"),
                "gh": gh,
            }
        )

    def to_frontend(return_to: str, params: dict[str, str]) -> RedirectResponse:
        return RedirectResponse(f"{return_to}#{urlencode(params)}", status_code=302)

    @app.get("/auth/providers")
    async def providers() -> dict[str, Any]:
        return {
            "providers": [{"id": p.id, "label": p.label, "type": p.type, "mode": p.mode, "showButton": p.show_button} for p in services.providers.values()],
            "password": None,  # email + password (NOMAD Keycloak): not available yet
            "registration": None,  # sign-up (NOMAD Keycloak): not available yet
            "proxy": {"enabled": services.github_app.configured},
        }

    @app.get("/auth/me")
    async def me(req: Request) -> dict[str, Any]:
        return public_session(session_of(req))

    @app.post("/auth/logout")
    async def logout(req: Request) -> Response:
        check_origin(req)
        res = Response(status_code=204)
        res.delete_cookie(session_cookie, path="/", httponly=True, samesite="lax", secure=secure_cookie)
        return res

    @app.post("/auth/session")
    async def exchange_handoff(req: Request) -> Any:
        """Hand-off → session cookie, once, and only for the tab that started the login (it proves the verifier)."""
        check_origin(req)
        body = await json_body(req)
        handoff, verifier = body.get("handoff"), body.get("verifier")
        if not isinstance(handoff, str) or not handoff or not isinstance(verifier, str) or not VERIFIER.match(verifier):
            raise ApiError(400, "missing_handoff", "Body must contain { handoff, verifier }.")
        box = services.tokens.unseal(handoff, HANDOFF)
        if not hmac.compare_digest(_b64(hashlib.sha256(verifier.encode()).digest()), box["binding"]):
            raise ApiError(400, "handoff_not_for_this_browser", "This sign-in was started in another browser or tab. Please sign in again.")
        if not services.used_handoffs.claim(box["id"], time.time() + HANDOFF_TTL_SECONDS):
            raise ApiError(400, "handoff_used", "This sign-in link was already used. Please sign in again.")
        token = services.tokens.sign_session({**box["claims"], "remember": body.get("remember") is True or None})
        claims = services.tokens.verify_session(token)
        res = JSONResponse(public_session(claims))
        set_session_cookie(res, token, claims)
        return res

    @app.post("/auth/password")
    async def password_login() -> None:
        raise ApiError(501, "password_login_disabled", "Email and password sign-in is not available yet.")

    @app.post("/auth/register")
    async def register() -> None:
        raise ApiError(501, "registration_disabled", "Creating accounts is not available yet.")

    @app.get("/auth/{provider_id}/login")
    async def start_login(provider_id: str, returnTo: str | None = None, binding: str | None = None) -> Response:  # noqa: N803
        provider = provider_of(provider_id)
        return_to = check_return_to(returnTo)
        if not binding or not BINDING.match(binding):
            raise ApiError(400, "invalid_binding", "binding must be base64url(sha256(verifier)) from the app.")
        pending = {"provider": provider.id, "state": secrets.token_urlsafe(24), "verifier": secrets.token_urlsafe(48), "returnTo": return_to, "binding": binding}
        challenge = _b64(hashlib.sha256(pending["verifier"].encode()).digest())
        res = RedirectResponse(provider.authorize_url(redirect_uri(provider.id), pending["state"], challenge), status_code=302)
        res.set_cookie(STATE_COOKIE, services.tokens.seal(pending, STATE_TTL_SECONDS, OAUTH_STATE), max_age=STATE_TTL_SECONDS, path="/auth", httponly=True, samesite="lax", secure=secure_cookie)
        return res

    @app.get("/auth/{provider_id}/callback")
    async def callback(req: Request, provider_id: str) -> Response:
        provider = provider_of(provider_id)
        sealed = req.cookies.get(STATE_COOKIE)
        if not sealed:
            raise ApiError(400, "no_login_in_progress", "No login in progress (cookie missing or expired).")
        pending = services.tokens.unseal(sealed, OAUTH_STATE)
        q = req.query_params

        def finish(res: RedirectResponse) -> RedirectResponse:
            res.delete_cookie(STATE_COOKIE, path="/auth", httponly=True, samesite="lax", secure=secure_cookie)
            return res

        if pending["provider"] != provider.id or q.get("state") != pending["state"]:
            return finish(to_frontend(pending["returnTo"], {"error": "state_mismatch", "error_description": "Login state did not match. Please try again."}))
        if q.get("error"):
            return finish(to_frontend(pending["returnTo"], {"error": q["error"], "error_description": q.get("error_description", "Login was cancelled.")}))
        try:
            result = await provider.complete_login(q.get("code", ""), redirect_uri(provider.id), pending["verifier"])
        except ApiError as e:
            return finish(to_frontend(pending["returnTo"], {"error": e.code, "error_description": e.message}))
        except httpx.HTTPError:
            return finish(to_frontend(pending["returnTo"], {"error": "upstream_unreachable", "error_description": "GitHub could not be reached. Please try again."}))
        box = {"claims": session_claims(provider, result), "binding": pending["binding"], "id": secrets.token_urlsafe(16)}
        handoff = services.tokens.seal(box, HANDOFF_TTL_SECONDS, HANDOFF)
        return finish(to_frontend(pending["returnTo"], {"handoff": handoff}))

    # ── GitHub proxy ────────────────────────────────────────────────────────
    async def user_token(session: dict[str, Any], renewed_session: list[str]) -> str | None:
        """GitHub logins: the user's own token, renewed shortly before it expires (→ a new session cookie)."""
        if not session.get("gh"):
            return None
        gh = services.tokens.unseal(session["gh"], GITHUB_TOKEN)
        if not gh.get("expiresAt") or gh["expiresAt"] / 1000 - RENEW_SECONDS > time.time():
            return gh["accessToken"]
        github = services.providers.get("github")
        if not github or not gh.get("refreshToken"):
            raise ApiError(401, "session_expired", "Your GitHub sign-in has expired. Please sign in again.")
        renewed = await github.refresh(gh["refreshToken"])
        sealed = services.tokens.seal(renewed, max(60, session["exp"] - int(time.time())), GITHUB_TOKEN)
        renewed_session.append(services.tokens.sign_session({**session, "gh": sealed}, keep_expiry=True))
        return renewed["accessToken"]

    @app.api_route("/github/{path:path}", methods=["GET", "POST", "PATCH", "PUT", "DELETE"])
    async def github_proxy(req: Request) -> Response:
        session = session_of(req)
        raw_path = req.scope.get("raw_path", b"").decode("latin-1") or req.url.path
        path = raw_path[len("/github") :] if raw_path.startswith("/github") else raw_path
        body = await json_body(req) if req.method in ("POST", "PATCH", "PUT") else None
        renewed: list[str] = []
        user = {"login": session.get("login"), "name": session.get("name"), "providerLabel": session.get("providerLabel")}
        res = await services.github_proxy.forward(req.method, path, dict(req.query_params), body, user, await user_token(session, renewed))
        headers = {k: res.headers[k] for k in PASS_HEADERS if k in res.headers}
        out = Response(res.content, status_code=res.status_code, media_type=res.headers.get("content-type", "application/json"), headers=headers)
        if renewed:
            set_session_cookie(out, renewed[0], session)
        return out

    # ── /vocab ──────────────────────────────────────────────────────────────
    vocab_base = f"{config.public_url}/vocab"

    def loaded():
        v = services.vocab.current
        if not v:
            raise ApiError(503, "vocab_loading", services.vocab.last_error or "The vocabulary is still loading. Try again in a moment.")
        return v

    def pick_format(req: Request, ext: str | None) -> str:
        given = ext or req.query_params.get("format")
        if given:
            wanted = ALIASES.get(given, given)
            if wanted == "html" or wanted in FORMATS:
                return wanted
            raise ApiError(406, "unsupported_format", f'Unknown format "{given}". Use ttl, jsonld, nt, owl (RDF/XML) or html.')
        chosen = best_type(req.headers.get("accept"), NEGOTIABLE)
        if not chosen:
            raise ApiError(406, "not_acceptable", "Available: text/html, text/turtle, application/ld+json, application/n-triples, application/rdf+xml.")
        return FROM_TYPE[chosen]

    def minimal_page(meta: dict[str, Any] | None, path: str) -> str:
        title = html.escape((meta or {}).get("label") or vocab_title)
        iri = f"<p><code>{html.escape(meta['iri'])}</code></p>" if meta and meta.get("iri") else ""
        desc = f"<p>{html.escape(meta['description'])}</p>" if meta and meta.get("description") else ""
        links = " · ".join(f'<a href="{html.escape(path)}.{f["ext"]}">{f["ext"]}</a>' for f in FORMATS.values())
        return f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{title}</title></head><body><h1>{title}</h1>{iri}{desc}<p>Download: {links}</p></body></html>'

    async def send(req: Request, v, fmt: str, path: str, key: str | None = None, iri: str | None = None, meta: dict[str, Any] | None = None) -> Response:
        etag = f'"{v.etag}-{fmt}"'
        headers = {
            "Vary": "Accept",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "public, max-age=300",
            "ETag": etag,
            "Link": ", ".join(f'<{path}.{f["ext"]}>; rel="alternate"; type="{f["type"]}"' for f in FORMATS.values()),
        }
        if etag in [t.strip() for t in req.headers.get("if-none-match", "").split(",")]:
            return Response(status_code=304, headers=headers)
        if fmt == "html":
            if shell:
                return HTMLResponse(
                    shell.render(
                        title=f"{meta['label']} · {vocab_title}" if meta else vocab_title,
                        description=meta.get("description") if meta else None,
                        alternates=[{"type": f["type"], "href": f"{path}.{f['ext']}"} for f in FORMATS.values()],
                        json_ld=await v.render_term(iri, "jsonld") if iri else None,
                    ),
                    headers=headers,
                )
            if config.vocab.html_url:
                return RedirectResponse(f"{config.vocab.html_url}/vocab" + (f"/{quote(key)}" if key else ""), status_code=302)
            return HTMLResponse(minimal_page(meta, path), headers=headers)
        headers["Content-Location"] = f"{path}.{FORMATS[fmt]['ext']}"
        body = await v.render_term(iri, fmt) if iri else await v.render_whole(fmt)
        return Response(body, media_type=FORMATS[fmt]["type"], headers=headers)

    @app.get("/vocab")
    async def vocab_whole(req: Request) -> Response:
        return await send(req, loaded(), pick_format(req, None), vocab_base)

    @app.get("/vocab.{ext}")
    async def vocab_whole_ext(req: Request, ext: str) -> Response:
        return await send(req, loaded(), pick_format(req, ext), vocab_base)

    @app.get("/vocab/_status")
    async def vocab_status() -> JSONResponse:
        return JSONResponse(services.vocab.status(), headers={"Access-Control-Allow-Origin": "*"})

    @app.post("/vocab/_reload")
    async def vocab_reload(req: Request) -> JSONResponse:
        """GitHub webhook (push): verified with VOCAB_WEBHOOK_SECRET, then reloads in the background."""
        secret = config.vocab.webhook_secret
        if not secret:
            raise ApiError(404, "not_found", "Webhook reload is not configured (VOCAB_WEBHOOK_SECRET).")
        expected = "sha256=" + hmac.new(secret.encode(), await req.body(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(req.headers.get("x-hub-signature-256", ""), expected):
            raise ApiError(401, "bad_signature", "Invalid webhook signature.")
        if req.headers.get("x-github-event") == "ping":  # sent once when the webhook is created
            return JSONResponse({"ok": True})
        task = asyncio.create_task(services.vocab.reload())
        services.background.add(task)
        task.add_done_callback(services.background.discard)
        return JSONResponse({"reloading": True}, status_code=202)

    @app.get("/vocab/{name}")
    async def vocab_term(req: Request, name: str) -> Response:
        v = loaded()
        stem, dot, ext = name.rpartition(".")
        has_ext = bool(dot) and ext in (*FORMATS, *ALIASES, "html")
        key = stem if has_ext else name
        iri = v.iri_of(key)
        if not iri:
            message = f'"{key}" is not a term of this vocabulary.'
            # Browsers get a page (the app shows its own "not found"); machines get JSON.
            if not has_ext and best_type(req.headers.get("accept"), ["application/json", "text/html"]) == "text/html":
                if shell:
                    page = shell.render(title=f"Not found · {vocab_title}", description=message)
                    return HTMLResponse(page, status_code=404, headers={"Vary": "Accept"})
                return HTMLResponse(minimal_page({"label": "Not found", "description": message}, vocab_base), status_code=404)
            raise ApiError(404, "unknown_term", message)
        return await send(req, v, pick_format(req, ext if has_ext else None), f"{vocab_base}/{quote(key)}", key, iri, v.meta(iri))

    # ── an institute's logo files (BRANDING_DIR), e.g. VITE_LOGO_URL=/branding/logo.svg ──
    @app.get("/branding/{name}")
    async def branding(name: str) -> Response:
        file = branding_file(config.branding_dir, name)
        if not file:
            raise ApiError(404, "not_found", f"GET /branding/{name} does not exist.")
        # An SVG opened on its own runs no script (it is shown through <img> in the app anyway).
        return FileResponse(file, media_type=BRANDING_TYPES[file.suffix.lower()], headers={"Cache-Control": "public, max-age=3600", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'"})

    # ── the web app (client-side routes: /doc, /graph, /auth/callback, …) ──
    if shell:

        @app.get("/runtime-config.js")
        async def runtime_config() -> Response:
            return Response(shell.config_script(config.app_runtime), media_type="text/javascript", headers={"Cache-Control": "no-cache"})

        @app.get("/{path:path}")
        async def web_app(req: Request, path: str) -> Response:
            file = shell.file(path)
            if file:
                return FileResponse(file, headers={"Cache-Control": "public, max-age=3600"})
            if best_type(req.headers.get("accept"), ["application/json", "text/html"]) != "text/html":
                raise ApiError(404, "not_found", f"GET /{path} does not exist.")
            return HTMLResponse(shell.render(), headers={"Cache-Control": "no-cache"})

    return app


if __name__ == "__main__":  # python -m app.main (development)
    import uvicorn

    load_dotenv(".env")
    uvicorn.run("app.main:create_app", factory=True, host="0.0.0.0", port=int(os.environ.get("PORT", "4000")), reload=True)
