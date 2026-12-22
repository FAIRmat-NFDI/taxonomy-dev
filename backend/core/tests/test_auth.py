import time

from app.tokens import GITHUB_TOKEN
from conftest import FRONTEND, github_login, sign_in


def test_lists_providers_for_the_frontend(make_client):
    data = make_client().get("/auth/providers").json()
    assert [(p["id"], p["mode"], p["showButton"]) for p in data["providers"]] == [("github", "proxy", True)]
    assert data["password"] is None and data["registration"] is None  # NOMAD Keycloak: not available yet
    assert data["proxy"]["enabled"] is True


def test_github_login_keeps_the_github_token_server_side(make_client, github):
    client = make_client()
    flow = github_login(client)
    authorize = flow["authorize"]
    assert f"{authorize.scheme}://{authorize.netloc}{authorize.path}" == "https://github.com/login/oauth/authorize"
    assert "redirect_uri=http%3A%2F%2Flocalhost%3A4000%2Fauth%2Fgithub%2Fcallback" in authorize.query
    assert "code_challenge_method=S256" in authorize.query
    landing = flow["landing"]
    assert f"{landing.scheme}://{landing.netloc}{landing.path}?{landing.query}" == f"{FRONTEND}/auth/callback?next=%2Fdoc"
    assert "ghu_" not in landing.fragment, "token must not appear in the URL"

    token_call = next(c for c in github.calls if c["path"] == "/login/oauth/access_token")
    assert token_call["body"]["client_secret"] == "gh-secret" and token_call["body"]["code_verifier"]

    res = client.post("/auth/session", json={"handoff": flow["fragment"]["handoff"], "verifier": flow["verifier"]})
    session = res.json()
    assert session["mode"] == "proxy" and session["user"]["login"] == "hari"
    assert session["user"]["avatarUrl"] == "https://avatars/x"
    assert "ghu_" not in res.text and "ghr_" not in res.text, "GitHub tokens must never reach the browser"
    assert "accessToken" not in session, "the session token is only in the HttpOnly cookie"
    cookie = res.headers["set-cookie"]
    assert cookie.startswith("tp_session=") and "HttpOnly" in cookie and "SameSite=lax" in cookie and "Path=/" in cookie
    assert "Max-Age" not in cookie  # not "remember me": gone when the browser closes

    me = client.get("/auth/me").json()
    assert me["user"]["login"] == "hari"


def test_proxy_uses_the_users_own_token(make_client, github):
    client = make_client()
    session = sign_in(client)
    github.calls.clear()
    assert session["user"]["login"] == "hari"
    res = client.post("/github/repos/FAIRmat-NFDI/ontology/issues", json={"title": "T", "body": "B"})
    assert res.status_code == 201
    call = next(c for c in github.calls if c["path"] == "/repos/FAIRmat-NFDI/ontology/issues")
    assert call["headers"]["authorization"] == "Bearer ghu_user"
    assert call["body"]["body"] == "B"  # no attribution: the user's own token
    assert not any("/access_tokens" in c["path"] for c in github.calls)
    assert "set-cookie" not in res.headers  # nothing renewed


def test_expired_github_token_is_renewed_without_extending_the_session(make_client, github):
    client = make_client(SESSION_TTL_SECONDS="3600")
    tokens = client.app.state.services.tokens
    gh = tokens.seal({"accessToken": "ghu_old", "refreshToken": "ghr_1", "expiresAt": int(time.time() * 1000) - 1000}, 3600, GITHUB_TOKEN)
    token = tokens.sign_session({"sub": "github:7", "provider": "github", "providerLabel": "GitHub", "login": "hari", "gh": gh})
    github.calls.clear()

    client.cookies.set("tp_session", token)
    res = client.get("/github/repos/FAIRmat-NFDI/ontology/issues")
    assert res.status_code == 200
    assert next(c for c in github.calls if c["path"] == "/repos/FAIRmat-NFDI/ontology/issues")["headers"]["authorization"] == "Bearer ghu_refreshed"
    assert "HttpOnly" in res.headers["set-cookie"]
    renewed = res.cookies["tp_session"]
    assert renewed != token
    assert tokens.verify_session(renewed)["exp"] == tokens.verify_session(token)["exp"]
    assert tokens.unseal(tokens.verify_session(renewed)["gh"], GITHUB_TOKEN)["accessToken"] == "ghu_refreshed"


def test_no_unauthenticated_token_refresh_route(make_client):
    # GitHub tokens are renewed server-side inside the proxy; there is no public refresh endpoint.
    assert make_client().post("/auth/github/refresh", json={"refreshToken": "ghr_1"}).status_code in (404, 405)


def test_sealed_blobs_are_bound_to_their_purpose(make_client):
    """The session's sealed GitHub token cannot be opened as a login hand-off (or anything else)."""
    client = make_client()
    sign_in(client)
    gh_claim = client.app.state.services.tokens.verify_session(client.cookies["tp_session"])["gh"]
    res = client.post("/auth/session", json={"handoff": gh_claim, "verifier": "v" * 43})
    assert res.status_code == 400 and "ghu_" not in res.text
    client.cookies.set("tp_oauth", gh_claim, path="/auth")
    cb = client.get("/auth/github/callback?code=x&state=y")
    assert cb.status_code == 400


def test_github_unreachable_during_login_goes_back_to_the_app(make_client, github):
    client = make_client()
    github.github_down = True
    flow = github_login(client)
    assert flow["fragment"]["error"] == "upstream_unreachable"


def test_rejects_foreign_return_to_and_forged_state(make_client):
    client = make_client()
    assert client.get("/auth/github/login?returnTo=https%3A%2F%2Fevil.example%2Fcb").status_code == 400
    client.get(f"/auth/github/login?returnTo={FRONTEND}/auth/callback&binding={'b' * 43}")
    cb = client.get("/auth/github/callback?code=x&state=forged")
    assert "error=state_mismatch" in cb.headers["location"]


def test_unavailable_logins_answer_501(make_client):
    client = make_client()
    assert client.post("/auth/password", json={"username": "a", "password": "b"}).status_code == 501
    assert client.post("/auth/register", json={}).status_code == 501
    assert client.get(f"/auth/keycloak/login?returnTo={FRONTEND}/x&binding={'b' * 43}").status_code == 404


def test_cors_only_for_allowed_origins(make_client):
    client = make_client()
    ok = client.options("/auth/providers", headers={"origin": FRONTEND, "access-control-request-method": "GET"})
    assert ok.headers.get("access-control-allow-origin") == FRONTEND
    other = client.options("/auth/providers", headers={"origin": "https://evil.example", "access-control-request-method": "GET"})
    assert other.headers.get("access-control-allow-origin") is None


def test_remember_me_keeps_the_cookie_until_the_session_ends(make_client):
    client = make_client(SESSION_TTL_SECONDS="3600")
    flow = github_login(client)
    res = client.post("/auth/session", json={"handoff": flow["fragment"]["handoff"], "verifier": flow["verifier"], "remember": True})
    assert "Max-Age=3600" in res.headers["set-cookie"] or "Max-Age=3599" in res.headers["set-cookie"]


def test_logout_clears_the_cookie(make_client):
    client = make_client()
    sign_in(client)
    assert client.get("/auth/me").status_code == 200
    res = client.post("/auth/logout")
    assert res.status_code == 204 and 'tp_session=""' in res.headers["set-cookie"]
    assert client.get("/auth/me").status_code == 401


def test_cookie_is_host_only_and_secure_on_https(make_client):
    client = make_client(PUBLIC_URL="https://taxonomy.example.org", FRONTEND_ORIGINS=f"{FRONTEND},https://taxonomy.example.org")
    client.base_url = "https://testserver"  # Secure cookies only travel over https
    flow = github_login(client)
    res = client.post(
        "/auth/session", json={"handoff": flow["fragment"]["handoff"], "verifier": flow["verifier"]}, headers={"origin": "https://taxonomy.example.org"}
    )
    cookie = res.headers["set-cookie"]
    assert cookie.startswith("__Host-tp_session=") and "Secure" in cookie and "Domain" not in cookie


def test_requests_from_other_sites_cannot_use_the_cookie(make_client):
    """CSRF: a page on another origin (even a sibling subdomain) cannot write with the user's cookie."""
    client = make_client()
    sign_in(client)
    evil = {"origin": "https://evil.example"}
    res = client.post("/github/repos/FAIRmat-NFDI/ontology/issues", json={"title": "T"}, headers=evil)
    assert res.status_code == 403 and res.json()["error"] == "bad_origin"
    assert client.post("/auth/logout", headers=evil).status_code == 403
    assert client.get("/auth/me", headers=evil).status_code == 200  # reads are protected by CORS instead
    client.headers.pop("origin")
    assert client.post("/github/repos/FAIRmat-NFDI/ontology/issues", json={"title": "T"}).status_code == 403  # no Origin
