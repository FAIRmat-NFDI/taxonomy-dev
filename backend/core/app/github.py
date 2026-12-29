"""GitHub: "Sign in with GitHub" (OAuth with PKCE), the GitHub App (installation tokens) and the proxy.

The proxy mirrors the GitHub REST API (`/github/repos/{o}/{r}/issues` ↔ `api.github.com/repos/{o}/{r}/issues`):
 - GitHub logins call GitHub with the user's own token (kept server-side, sealed in the session);
 - other logins (planned: NOMAD Keycloak, Helmholtz ID) use the GitHub App on behalf of the user, with an
   attribution line on every write.
Safety: only the routes below, only repositories in GITHUB_PROXY_REPOS, only allow-listed body fields."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from urllib.parse import unquote, urlencode

import httpx
import jwt

from .config import GitHubConfig
from .errors import ApiError

USER_AGENT = "fairtaxonomy-backend"
API_HEADERS = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": USER_AGENT}


class GitHubOAuth:
    """GitHub's token endpoint needs the client secret and has no CORS, so this server does the exchange."""

    id = "github"
    label = "GitHub"
    type = "github"
    mode = "proxy"
    show_button = True

    def __init__(self, cfg: GitHubConfig, http: httpx.AsyncClient):
        self.cfg = cfg
        self.http = http

    def authorize_url(self, redirect_uri: str, state: str, code_challenge: str) -> str:
        params = {
            "client_id": self.cfg.client_id,
            "redirect_uri": redirect_uri,
            "state": state,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            "allow_signup": "true",
        }
        return f"{self.cfg.web_url}/login/oauth/authorize?{urlencode(params)}"

    async def _token_request(self, params: dict[str, str]) -> dict[str, Any]:
        res = await self.http.post(
            f"{self.cfg.web_url}/login/oauth/access_token",
            data={"client_id": self.cfg.client_id, "client_secret": self.cfg.client_secret, **params},
            headers={"Accept": "application/json"},
        )
        try:
            data = res.json()
        except ValueError:
            data = {}
        if res.is_error or data.get("error") or not data.get("access_token"):
            status = 401 if data.get("error") == "bad_refresh_token" else 502
            raise ApiError(status, data.get("error", "github_token_error"), data.get("error_description", f"GitHub token request failed ({res.status_code})."))
        expires_in = data.get("expires_in")
        return {
            "accessToken": data["access_token"],
            "refreshToken": data.get("refresh_token"),
            "expiresAt": int(time.time() * 1000) + int(expires_in) * 1000 if expires_in else None,
        }

    async def complete_login(self, code: str, redirect_uri: str, code_verifier: str) -> dict[str, Any]:
        tokens = await self._token_request({"code": code, "redirect_uri": redirect_uri, "code_verifier": code_verifier})
        res = await self.http.get(f"{self.cfg.api_url}/user", headers={**API_HEADERS, "Authorization": f"Bearer {tokens['accessToken']}"})
        if res.is_error:
            raise ApiError(502, "github_user_error", f"Could not read the GitHub user ({res.status_code}).")
        u = res.json()
        user = {"id": str(u["id"]), "login": u["login"], "name": u.get("name"), "email": u.get("email"), "avatarUrl": u.get("avatar_url")}
        return {"user": user, **tokens}

    async def refresh(self, refresh_token: str) -> dict[str, Any]:
        """GitHub App user tokens expire (8 h by default); refreshing needs the secret too."""
        return await self._token_request({"grant_type": "refresh_token", "refresh_token": refresh_token})


class GitHubApp:
    """App JWT (RS256) → short-lived installation tokens, cached until shortly before they expire."""

    def __init__(self, cfg: GitHubConfig, http: httpx.AsyncClient):
        self.cfg = cfg
        self.http = http
        self.configured = bool(cfg.app_id and cfg.private_key)
        self._installations: dict[str, int] = {}
        self._tokens: dict[int, tuple[str, float]] = {}

    def _app_jwt(self) -> str:
        now = int(time.time())
        return jwt.encode({"iat": now - 60, "exp": now + 540, "iss": self.cfg.app_id}, self.cfg.private_key, algorithm="RS256")

    async def _call(self, method: str, path: str) -> dict[str, Any]:
        res = await self.http.request(method, f"{self.cfg.api_url}{path}", headers={**API_HEADERS, "Authorization": f"Bearer {self._app_jwt()}"})
        try:
            data = res.json()
        except ValueError:
            data = {}
        if res.is_error:
            if res.status_code == 404:
                raise ApiError(403, "app_not_installed", data.get("message", "The GitHub App is not installed on this repository."))
            raise ApiError(502, "github_app_error", data.get("message", f"GitHub App request failed ({res.status_code})."))
        return data

    def invalidate(self, owner: str, repo: str) -> None:
        """Forget the cached installation and its token (the App was reinstalled, or the token was revoked)."""
        installation = self._installations.pop(f"{owner}/{repo}".lower(), None)
        if installation is not None:
            self._tokens.pop(installation, None)

    async def installation_token(self, owner: str, repo: str) -> str:
        if not self.configured:
            raise ApiError(501, "proxy_not_configured", "GITHUB_APP_ID / GITHUB_APP_PRIVATE_KEY are not set.")
        key = f"{owner}/{repo}".lower()
        cached_id = key in self._installations
        if not cached_id:
            self._installations[key] = (await self._call("GET", f"/repos/{owner}/{repo}/installation"))["id"]
        installation = self._installations[key]
        cached = self._tokens.get(installation)
        if cached and cached[1] - 300 > time.time():
            return cached[0]
        try:
            data = await self._call("POST", f"/app/installations/{installation}/access_tokens")
        except ApiError as e:
            if not (cached_id and e.code == "app_not_installed"):
                raise
            self.invalidate(owner, repo)  # stale installation id: look it up once more
            return await self.installation_token(owner, repo)
        expires = datetime.fromisoformat(data["expires_at"].replace("Z", "+00:00")).timestamp()
        self._tokens[installation] = (data["token"], expires)
        return data["token"]


@dataclass(frozen=True)
class Route:
    method: str
    pattern: re.Pattern[str]
    fields: tuple[str, ...] | None = None  # allowed body fields
    attribute: str | None = None  # field that gets the attribution line (App calls only)


_REPO = r"/repos/(?P<owner>[^/]+)/(?P<repo>[^/]+)"
ROUTES = [
    Route("GET", re.compile(rf"^{_REPO}$")),
    Route("GET", re.compile(rf"^{_REPO}/branches$")),
    Route("GET", re.compile(rf"^{_REPO}/contents(?:/.*)?$")),
    Route("GET", re.compile(rf"^{_REPO}/git/blobs/[0-9a-f]{{40}}$")),
    Route("GET", re.compile(rf"^{_REPO}/git/trees/[^/]+$")),  # a commit's file list (the repository's presets/)
    Route("GET", re.compile(rf"^{_REPO}/issues$")),
    Route("GET", re.compile(rf"^{_REPO}/issues/\d+$")),
    Route("GET", re.compile(rf"^{_REPO}/issues/\d+/comments$")),
    Route("POST", re.compile(rf"^{_REPO}/issues$"), ("title", "body"), "body"),
    Route("POST", re.compile(rf"^{_REPO}/issues/\d+/comments$"), ("body",), "body"),
    # Close an issue: state fields only, no attribution (the state change itself is the action)
    Route("PATCH", re.compile(rf"^{_REPO}/issues/\d+$"), ("state", "state_reason")),
]
QUERY_PARAMS = ("ref", "per_page", "page", "state", "sort", "direction", "since", "recursive")


def attribution(user: dict[str, Any]) -> str:
    who = f"**{user['name']}** ({user['login']})" if user.get("name") else f"**{user['login']}**"
    return f"\n\n---\n<sub>Submitted via FAIRTaxonomy by {who}, signed in with {user.get('providerLabel')}.</sub>"


def _is_dot_segment(segment: str) -> bool:
    """'.', '..' and encoded forms like '%2e%2E' (URL parsers treat them as dot segments)."""
    try:
        return re.fullmatch(r"\.{1,2}", unquote(segment, errors="strict")) is not None
    except UnicodeDecodeError:
        return True


class GitHubProxy:
    def __init__(self, cfg: GitHubConfig, app: GitHubApp, http: httpx.AsyncClient):
        self.cfg = cfg
        self.app = app
        self.http = http

    def match(self, method: str, path: str) -> tuple[Route, str, str] | None:
        if any(_is_dot_segment(s) for s in path.split("/")):
            return None
        for route in ROUTES:
            m = route.pattern.match(path) if route.method == method else None
            if m:
                return route, m["owner"], m["repo"]
        return None

    async def forward(
        self, method: str, path: str, query: dict[str, str], body: Any, user: dict[str, Any], user_token: str | None
    ) -> httpx.Response:
        """`path` is the raw (undecoded) request path below /github. `user_token`: the user's own GitHub token."""
        hit = self.match(method, path)
        if not hit:
            raise ApiError(403, "route_not_allowed", f"{method} {path} is not available through the proxy.")
        route, owner, repo = hit
        if f"{owner}/{repo}".lower() not in self.cfg.proxy_repos:
            raise ApiError(403, "repo_not_allowed", f"{owner}/{repo} is not enabled for the proxy.")

        payload = None
        if route.fields:
            given = body if isinstance(body, dict) else {}
            payload = {f: given[f] for f in route.fields if f in given}
            if route.attribute and not user_token:
                payload[route.attribute] = f"{payload.get(route.attribute, '')}{attribution(user)}"

        params = {k: query[k] for k in QUERY_PARAMS if k in query}
        url = f"{self.cfg.api_url}{path}" + (f"?{urlencode(params)}" if params else "")

        async def send(token: str) -> httpx.Response:
            return await self.http.request(
                method, httpx.URL(url), headers={**API_HEADERS, "Authorization": f"Bearer {token}"}, json=payload
            )

        if user_token:
            return await send(user_token)
        res = await send(await self.app.installation_token(owner, repo))
        if res.status_code == 401:  # revoked installation token: get a fresh one once
            self.app.invalidate(owner, repo)
            res = await send(await self.app.installation_token(owner, repo))
        return res
