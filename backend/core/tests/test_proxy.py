import pytest

from conftest import FRONTEND, sign_in


@pytest.fixture
def app_token(make_client):
    """A session without a GitHub token (as NOMAD / Helmholtz users will have): proxy calls use the GitHub App."""
    client = make_client()
    token = client.app.state.services.tokens.sign_session(
        {"sub": "keycloak:u-1", "provider": "keycloak", "providerLabel": "NOMAD", "login": "jdoe", "name": "Jane Doe"}
    )
    client.cookies.set("tp_session", token)
    return client, {"origin": FRONTEND}


def test_mirrors_github_paths_with_an_installation_token(app_token, github):
    client, auth = app_token
    res = client.get("/github/repos/FAIRmat-NFDI/ontology/contents/ontology/main.ttl?ref=dev&evil=1", headers=auth)
    assert res.status_code == 200
    forwarded = github.calls[-1]
    assert forwarded["url"] == "https://api.github.com/repos/FAIRmat-NFDI/ontology/contents/ontology/main.ttl?ref=dev"
    assert forwarded["headers"]["authorization"] == "Bearer ghs_installation"


def test_lists_a_commits_files_for_the_repository_presets(app_token, github):
    client, auth = app_token
    sha = "6f32bbe62375ad0b7fd275972203c7789558ab77"
    res = client.get(f"/github/repos/FAIRmat-NFDI/ontology/git/trees/{sha}?recursive=1", headers=auth)
    assert res.status_code == 200
    assert github.calls[-1]["url"] == f"https://api.github.com/repos/FAIRmat-NFDI/ontology/git/trees/{sha}?recursive=1"
    proxy = client.app.state.services.github_proxy
    assert proxy.match("GET", "/repos/FAIRmat-NFDI/ontology/git/trees/feature%2Fx") is not None
    assert proxy.match("GET", "/repos/FAIRmat-NFDI/ontology/git/trees/a/b") is None
    assert proxy.match("POST", "/repos/FAIRmat-NFDI/ontology/git/trees/x") is None


def test_creates_issues_with_attribution_and_only_allowed_fields(app_token, github):
    client, auth = app_token
    res = client.post("/github/repos/FAIRmat-NFDI/ontology/issues", json={"title": "Typo", "body": "Fix label", "assignees": ["x"]}, headers=auth)
    assert res.status_code == 201
    sent = github.calls[-1]["body"]
    assert sorted(sent) == ["body", "title"]
    assert sent["body"] == "Fix label\n\n---\n<sub>Submitted via FAIRTaxonomy by **Jane Doe** (jdoe), signed in with NOMAD.</sub>"


def test_caches_the_installation_token(app_token, github):
    client, auth = app_token
    client.get("/github/repos/FAIRmat-NFDI/ontology/branches", headers=auth)
    before = sum(c["path"].endswith("/access_tokens") for c in github.calls)
    client.get("/github/repos/FAIRmat-NFDI/ontology/branches", headers=auth)
    assert sum(c["path"].endswith("/access_tokens") for c in github.calls) == before


def test_blocks_other_repositories_routes_and_anonymous_calls(app_token, make_client):
    client, auth = app_token
    assert client.get("/github/repos/someone/else/issues", headers=auth).status_code == 403
    assert client.delete("/github/repos/FAIRmat-NFDI/ontology", headers=auth).status_code == 403
    assert client.get("/github/user", headers=auth).status_code == 403
    assert make_client().get("/github/repos/FAIRmat-NFDI/ontology/issues").status_code == 401  # no session cookie


def test_blocks_encoded_dot_segments(app_token, github):
    client, auth = app_token
    proxy = client.app.state.services.github_proxy
    for path in ["/repos/FAIRmat-NFDI/ontology/contents/%2E%2E/%2E%2E/someone/else/issues", "/repos/FAIRmat-NFDI/ontology/contents/%2e%2e/x", "/repos/FAIRmat-NFDI/ontology/contents/./x"]:
        assert proxy.match("GET", path) is None, path
    before = len(github.calls)
    assert client.get("/github/repos/FAIRmat-NFDI/ontology/contents/%2E%2E/%2E%2E/someone/else/issues", headers=auth).status_code == 403
    assert len(github.calls) == before, "nothing may be forwarded"


def test_closes_issues_with_state_fields_only(app_token, github):
    client, auth = app_token
    res = client.patch("/github/repos/FAIRmat-NFDI/ontology/issues/5", json={"state": "closed", "state_reason": "completed", "title": "hijack"}, headers=auth)
    assert res.status_code == 200
    assert github.calls[-1]["method"] == "PATCH"
    assert github.calls[-1]["body"] == {"state": "closed", "state_reason": "completed"}


def test_github_login_session_works_with_the_proxy(make_client, github):
    client = make_client()
    session = sign_in(client)
    assert session["mode"] == "proxy"
    res = client.get("/github/repos/FAIRmat-NFDI/ontology/branches")
    assert res.status_code == 200


def test_unreachable_github_is_a_502(app_token):
    client, auth = app_token
    res = client.get("/github/repos/FAIRmat-NFDI/ontology/contents/unreachable", headers=auth)
    assert res.status_code == 502 and res.json()["error"] == "upstream_unreachable"


def test_revoked_installation_token_is_replaced_once(app_token, github):
    client, auth = app_token
    client.get("/github/repos/FAIRmat-NFDI/ontology/branches", headers=auth)  # caches installation + token
    tokens_before = sum(c["path"].endswith("/access_tokens") for c in github.calls)
    github.revoke_next_installation_token = True
    res = client.get("/github/repos/FAIRmat-NFDI/ontology/branches", headers=auth)
    assert res.status_code == 200
    assert sum(c["path"].endswith("/access_tokens") for c in github.calls) == tokens_before + 1


def test_passes_rate_limit_and_pagination_headers(app_token):
    client, auth = app_token
    res = client.get("/github/repos/FAIRmat-NFDI/ontology/issues", headers=auth)
    assert res.headers["x-ratelimit-remaining"] == "4999"
    assert 'rel="next"' in res.headers["link"]
    assert "x-github-request-id" not in res.headers
