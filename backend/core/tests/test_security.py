"""Hand-off binding and single use, request body limits, baseline response headers."""

import hashlib
import hmac

from conftest import FRONTEND, SAMPLE, binding_of, github_login


def redeem(client, flow, verifier=None):
    return client.post("/auth/session", json={"handoff": flow["fragment"]["handoff"], "verifier": verifier or flow["verifier"]})


# ── login hand-offs ────────────────────────────────────────────────────────
def test_handoff_is_single_use(make_client):
    client = make_client()
    flow = github_login(client)
    assert redeem(client, flow).status_code == 200
    again = redeem(client, flow)
    assert again.status_code == 400 and again.json()["error"] == "handoff_used"


def test_handoff_only_works_in_the_tab_that_started_the_login(make_client):
    """A leaked / shared callback link (#handoff=…) is useless elsewhere: the other browser lacks the verifier."""
    client = make_client()
    flow = github_login(client)
    other_browser = redeem(client, flow, verifier="x" * 43)
    assert other_browser.status_code == 400 and other_browser.json()["error"] == "handoff_not_for_this_browser"
    assert client.post("/auth/session", json={"handoff": flow["fragment"]["handoff"]}).status_code == 400  # no verifier
    assert redeem(client, flow).status_code == 200  # the failed attempts did not burn it for the real tab


def test_login_requires_a_binding(make_client):
    client = make_client()
    return_to = f"{FRONTEND}/auth/callback"
    assert client.get("/auth/github/login", params={"returnTo": return_to}).json()["error"] == "invalid_binding"
    assert client.get("/auth/github/login", params={"returnTo": return_to, "binding": "short"}).status_code == 400
    assert client.get("/auth/github/login", params={"returnTo": return_to, "binding": binding_of("v" * 43)}).status_code == 302


def test_attacker_link_cannot_sign_a_victim_in(make_client):
    """Login CSRF: the attacker's own callback URL fails in the victim's browser (no state cookie there)."""
    attacker = make_client()
    flow = github_login(attacker)
    victim = make_client()
    code_link = f"/auth/github/callback?code=abc&{flow['authorize'].query}"
    assert victim.get(code_link).status_code == 400  # no login in progress in this browser
    assert redeem(victim, flow, verifier="y" * 43).status_code == 400


# ── body limits ────────────────────────────────────────────────────────────
def test_oversized_bodies_are_rejected_before_parsing(make_client):
    client = make_client()
    big = b'{"handoff":"' + b"a" * (8 * 1024 * 1024) + b'"}'
    res = client.post("/auth/session", content=big, headers={"content-type": "application/json", "origin": FRONTEND})
    assert res.status_code == 413 and res.json()["error"] == "body_too_large"
    assert res.headers.get("access-control-allow-origin") == FRONTEND  # the app can read the error


def test_streamed_bodies_without_length_are_counted(make_client):
    client = make_client()
    chunks = (b"a" * 16 * 1024 for _ in range(8))  # 128 KiB, no Content-Length
    res = client.post("/auth/session", content=chunks, headers={"content-type": "application/json"})
    assert res.status_code == 413


def test_issue_texts_and_webhooks_get_room(make_client):
    client = make_client(VOCAB_WEBHOOK_SECRET="hook-secret", VOCAB_FILE=str(SAMPLE))
    token = client.app.state.services.tokens.sign_session({"sub": "keycloak:u", "provider": "keycloak", "providerLabel": "NOMAD", "login": "j"})
    client.cookies.set("tp_session", token)
    res = client.post("/github/repos/FAIRmat-NFDI/ontology/issues", json={"title": "T", "body": "x" * 200_000})
    assert res.status_code == 201
    payload = b'{"commits":"' + b"c" * 1_500_000 + b'"}'
    sig = "sha256=" + hmac.new(b"hook-secret", payload, hashlib.sha256).hexdigest()
    hook = client.post("/vocab/_reload", content=payload, headers={"content-type": "application/json", "x-hub-signature-256": sig})
    assert hook.status_code == 202
    assert client.post("/vocab/_reload", content=b"x" * (3 * 1024 * 1024)).status_code == 413


def test_webhook_ping_does_not_reload(make_client):
    client = make_client(VOCAB_WEBHOOK_SECRET="hook-secret", VOCAB_FILE=str(SAMPLE))
    body = b'{"zen":"hi"}'
    sig = "sha256=" + hmac.new(b"hook-secret", body, hashlib.sha256).hexdigest()
    res = client.post("/vocab/_reload", content=body, headers={"x-hub-signature-256": sig, "x-github-event": "ping"})
    assert res.status_code == 200 and res.json() == {"ok": True}


# ── response headers ───────────────────────────────────────────────────────
def test_baseline_security_headers(make_client):
    client = make_client()
    res = client.get("/health")
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.headers["x-frame-options"] == "DENY"
    assert "strict-transport-security" not in res.headers  # http:// locally
    assert client.get("/auth/providers").headers["cache-control"] == "no-store"
    assert make_client(PUBLIC_URL="https://taxonomy.example.org").get("/health").headers["strict-transport-security"]


def test_content_security_policy_allows_only_our_scripts(make_client):
    csp = make_client().get("/health").headers["content-security-policy"]
    policy = dict(part.split(" ", 1) for part in csp.split("; "))
    assert policy["script-src"] == "'self' 'wasm-unsafe-eval'"  # no 'unsafe-inline', no 'unsafe-eval', no CDNs
    assert policy["connect-src"] == "'self' https://api.github.com https://raw.githubusercontent.com"
    assert policy["frame-ancestors"] == "'none'" and policy["object-src"] == "'none'"
