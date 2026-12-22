"""Test helpers: the real app against simulated github.com / api.github.com (httpx.MockTransport)."""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
import time
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, parse_qsl, urlencode, urlsplit

import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from app.config import load_config
from app.main import create_app

FRONTEND = "http://localhost:5173"
SAMPLE = Path(__file__).resolve().parents[3] / "samples" / "example-main.ttl"
PRIVATE_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048).private_bytes(
    serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL, serialization.NoEncryption()
).decode()


class FakeGitHub:
    """Stand-in for github.com and api.github.com; every request is recorded in `calls`."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.revoke_next_installation_token = False  # next App call answers 401 (revoked token)
        self.github_down = False  # github.com (token exchange) unreachable

    def handler(self, request: httpx.Request) -> httpx.Response:
        url = request.url
        body: Any = None
        if request.content:
            ctype = request.headers.get("content-type", "")
            body = dict(parse_qsl(request.content.decode())) if "form" in ctype else json.loads(request.content)
        self.calls.append({"method": request.method, "url": str(url), "path": url.raw_path.decode().split("?")[0], "headers": dict(request.headers), "body": body})
        path = url.path
        if "unreachable" in path or (self.github_down and url.host == "github.com"):
            raise httpx.ConnectError("connection refused", request=request)
        if self.revoke_next_installation_token and request.headers.get("authorization") == "Bearer ghs_installation" and "/installation" not in path:
            self.revoke_next_installation_token = False
            return httpx.Response(401, json={"message": "Bad credentials"})
        if url.host == "github.com" and path == "/login/oauth/access_token":
            if body.get("grant_type") == "refresh_token":
                return httpx.Response(200, json={"access_token": "ghu_refreshed", "refresh_token": "ghr_2", "expires_in": 28800})
            if not body.get("client_secret") or not body.get("code_verifier"):
                return httpx.Response(200, json={"error": "incorrect_client_credentials"})
            return httpx.Response(200, json={"access_token": "ghu_user", "refresh_token": "ghr_1", "expires_in": 28800})
        if url.host == "api.github.com":
            if path == "/user":
                return httpx.Response(200, json={"id": 7, "login": "hari", "name": "Hari", "avatar_url": "https://avatars/x"})
            if path == "/repos/FAIRmat-NFDI/ontology/installation":
                return httpx.Response(200, json={"id": 99})
            if path == "/app/installations/99/access_tokens":
                expires = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 3600))
                return httpx.Response(201, json={"token": "ghs_installation", "expires_at": expires})
            if path == "/repos/FAIRmat-NFDI/ontology/issues" and request.method == "POST":
                return httpx.Response(201, json={"number": 1, **(body or {})})
            if path.startswith("/repos/FAIRmat-NFDI/ontology/"):
                return httpx.Response(200, json={"ok": True, "path": path}, headers={"x-ratelimit-remaining": "4999", "link": '<https://api.github.com/x?page=2>; rel="next"', "x-github-request-id": "internal"})
            return httpx.Response(404, json={"message": "Not Found"})
        return httpx.Response(599, json={"message": f"unexpected {url}"})


def make_config(**overrides: str):
    env = {
        "PORT": "0",
        "PUBLIC_URL": "http://localhost:4000",
        "FRONTEND_ORIGINS": FRONTEND,
        "SESSION_SECRET": "test-secret",
        "GITHUB_CLIENT_ID": "Iv23test",
        "GITHUB_CLIENT_SECRET": "gh-secret",
        "GITHUB_APP_ID": "12345",
        "GITHUB_APP_PRIVATE_KEY": PRIVATE_KEY,
        "GITHUB_PROXY_REPOS": "FAIRmat-NFDI/ontology",
        "VOCAB_REFRESH_SECONDS": "0",
        **overrides,
    }
    return load_config(env)


@pytest.fixture
def github() -> FakeGitHub:
    return FakeGitHub()


@pytest.fixture
def make_client(github: FakeGitHub):
    clients: list[TestClient] = []

    def make(**overrides: str) -> TestClient:
        app = create_app(make_config(**overrides), transport=httpx.MockTransport(github.handler))
        client = TestClient(app, follow_redirects=False, headers={"origin": FRONTEND})  # like the app in a browser
        client.__enter__()
        clients.append(client)
        if app.state.services.vocab.enabled:  # wait for the first load
            for _ in range(200):
                if app.state.services.vocab.current or app.state.services.vocab.last_error:
                    break
                time.sleep(0.02)
        return client

    yield make
    for c in clients:
        c.__exit__(None, None, None)


def binding_of(verifier: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


def github_login(client: TestClient) -> dict[str, Any]:
    """Browser-like login: /login (with the tab's binding) → GitHub → /callback → frontend#handoff."""
    return_to = f"{FRONTEND}/auth/callback?next=%2Fdoc"
    verifier = secrets.token_urlsafe(32)
    start = client.get(f"/auth/github/login?{urlencode({'returnTo': return_to, 'binding': binding_of(verifier)})}")
    authorize = urlsplit(start.headers["location"])
    state = parse_qs(authorize.query)["state"][0]
    cb = client.get(f"/auth/github/callback?code=abc&state={state}")
    landing = urlsplit(cb.headers["location"])
    return {"authorize": authorize, "landing": landing, "fragment": dict(parse_qsl(landing.fragment)), "verifier": verifier}


def sign_in(client: TestClient) -> dict[str, Any]:
    """Full GitHub login in one tab → the session JSON (the session itself is the client's cookie)."""
    flow = github_login(client)
    return client.post("/auth/session", json={"handoff": flow["fragment"]["handoff"], "verifier": flow["verifier"]}).json()
