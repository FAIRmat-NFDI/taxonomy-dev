import asyncio
import hashlib
import hmac
import json

import httpx
import pytest
from rdflib import BNode, Graph, URIRef
from rdflib.namespace import OWL, RDF, RDFS

from app.config import VocabConfig
from app.github import GitHubApp
from app.vocab import VocabService, build_vocabulary
from conftest import SAMPLE, make_config

NS = "https://example.org/fairmat/playground#"
TEXT = SAMPLE.read_text()
VOCAB = build_vocabulary(TEXT)


def shape(graph: Graph) -> list[str]:
    """Triples with blank nodes erased — enough to compare round trips."""
    term = lambda t: "_" if isinstance(t, BNode) else repr(t)  # noqa: E731
    return sorted(" ".join(term(x) for x in t) for t in graph)


def has(local: str, s=None, p=None, o=None) -> bool:
    return any(True for _ in VOCAB.describe(VOCAB.iri_of(local)).triples((s, p, o)))


# ── a term's description = its axioms (OWL API rule) ───────────────────────
def test_own_statements_with_their_anonymous_structures():
    assert has("CoatedSubstrate", URIRef(f"{NS}CoatedSubstrate"), RDFS.subClassOf, URIRef(f"{NS}Substrate"))
    assert has("CoatedSubstrate", None, OWL.someValuesFrom, URIRef(f"{NS}Layer"))


def test_symmetric_axioms_written_on_the_other_side():
    assert has("Person", URIRef(f"{NS}Instrument"), OWL.disjointWith, URIRef(f"{NS}Person"))
    assert has("bob", URIRef(f"{NS}alice"), OWL.differentFrom, URIRef(f"{NS}bob"))
    assert has("sample_001", URIRef(f"{NS}S-001-legacy"), OWL.sameAs, URIRef(f"{NS}sample_001"))


def test_nary_axioms_with_the_whole_list():
    assert has("Person", None, RDF.type, OWL.AllDisjointClasses)
    assert has("Person", None, RDF.first, URIRef(f"{NS}Measurement"))
    assert has("sample_001", None, RDF.type, OWL.AllDifferent)


def test_axiom_annotations_and_negative_assertions():
    assert has("CoatedSubstrate", None, OWL.annotatedSource, URIRef(f"{NS}CoatedSubstrate"))
    assert has("sample_002", None, OWL.sourceIndividual, URIRef(f"{NS}sample_002"))


def test_usage_by_other_entities_stays_out():
    assert not has("Sample", None, RDFS.subClassOf, URIRef(f"{NS}Sample"))


@pytest.mark.parametrize("fmt,parse_as", [("ttl", "turtle"), ("nt", "nt"), ("owl", "xml"), ("jsonld", "json-ld")])
def test_every_format_round_trips(fmt, parse_as):
    for local in ["CoatedSubstrate", "Person", "sample_001"]:
        iri = VOCAB.iri_of(local)
        assert shape(Graph().parse(data=VOCAB.term(iri, fmt), format=parse_as)) == shape(VOCAB.describe(iri)), (local, fmt)


def test_turtle_and_jsonld_nest_anonymous_structures():
    iri = VOCAB.iri_of("CoatedSubstrate")
    assert "rdfs:subClassOf [ a owl:Restriction" in VOCAB.term(iri, "ttl")
    doc = json.loads(VOCAB.term(iri, "jsonld"))
    main = next(n for n in doc.get("@graph", [doc]) if n.get("@id") == iri)
    parents = main["rdfs:subClassOf"] if isinstance(main["rdfs:subClassOf"], list) else [main["rdfs:subClassOf"]]
    assert any(p.get("@type") == "owl:Restriction" and "@id" not in p for p in parents)


# ── HTTP ───────────────────────────────────────────────────────────────────
@pytest.fixture
def vocab_client(make_client, tmp_path):
    (tmp_path / "index.html").write_text('<!doctype html><html><head><title>FAIRTaxonomy</title></head><body><div id="root"></div></body></html>')
    (tmp_path / "app.js").write_text("console.log(1)")
    return make_client(
        VOCAB_FILE=str(SAMPLE),
        VOCAB_WEBHOOK_SECRET="hook-secret",
        STATIC_DIR=str(tmp_path),
        VITE_GH_OWNER="FAIRmat-NFDI",
        VITE_GH_REPO="ontology",
        VITE_GH_BRANCH="develop",
        VITE_APP_TITLE="FAIRmat Properties Taxonomy",
    )


def test_status(vocab_client):
    s = vocab_client.get("/vocab/_status").json()
    assert s["ready"] and s["baseIri"] == NS and s["terms"] > 50


def test_one_url_machine_formats_by_accept_header(vocab_client):
    ttl = vocab_client.get("/vocab/Sample", headers={"accept": "text/turtle", "origin": "https://any-site.example"})
    assert ttl.status_code == 200 and ttl.headers["content-type"].startswith("text/turtle")
    assert "Accept" in ttl.headers["vary"] and ttl.headers["access-control-allow-origin"] == "*"  # CORS may add "Origin"
    assert ttl.headers["content-location"].endswith("/vocab/Sample.ttl")
    assert "owl:Restriction" in ttl.text
    assert vocab_client.get("/vocab/Sample", headers={"accept": "application/ld+json"}).headers["content-type"].startswith("application/ld+json")
    assert vocab_client.get("/vocab/Sample.nt").text.count(f"<{NS}Sample>") > 0
    xml = vocab_client.get("/vocab/Sample", headers={"accept": "application/rdf+xml"})
    assert xml.headers["content-type"].startswith("application/rdf+xml") and xml.headers["content-location"].endswith("/vocab/Sample.owl")
    assert vocab_client.get("/vocab/Sample.rdf").headers["content-type"].startswith("application/rdf+xml")
    assert vocab_client.get("/vocab/Sample.xml").headers["content-type"].startswith("application/rdf+xml")


def test_browsers_get_the_web_app_with_term_metadata(vocab_client):
    page = vocab_client.get("/vocab/Sample", headers={"accept": "text/html,application/xhtml+xml"}).text
    assert "<title>sample · FAIRmat Properties Taxonomy vocabulary</title>" in page
    assert '<meta name="description" content="A portion of material' in page
    assert '<link rel="alternate" type="text/turtle" href="http://localhost:4000/vocab/Sample.ttl">' in page
    assert '<script type="application/ld+json">' in page
    assert '<script src="/runtime-config.js"></script>' in page and "<script>" not in page  # no inline scripts (CSP)
    js = vocab_client.get("/runtime-config.js")
    assert js.headers["content-type"].startswith("text/javascript")
    assert 'window.__FAIRTAXONOMY__={"VITE_GH_OWNER": "FAIRmat-NFDI", "VITE_GH_REPO": "ontology", "VITE_GH_BRANCH": "develop", "VITE_APP_TITLE": "FAIRmat Properties Taxonomy", "VITE_API_BASE_URL": "/"}' in js.text


def test_whole_vocabulary(vocab_client):
    assert vocab_client.get("/vocab.ttl").text == TEXT
    assert vocab_client.get("/vocab", headers={"accept": "application/ld+json"}).headers["content-type"].startswith("application/ld+json")
    assert vocab_client.get("/vocab.owl").headers["content-type"].startswith("application/rdf+xml")


def test_etag_unknown_terms_and_formats(vocab_client):
    first = vocab_client.get("/vocab/Layer.ttl")
    assert vocab_client.get("/vocab/Layer.ttl", headers={"if-none-match": first.headers["etag"]}).status_code == 304
    assert vocab_client.get("/vocab/NoSuchThing", headers={"accept": "text/turtle"}).status_code == 404
    page = vocab_client.get("/vocab/NoSuchThing", headers={"accept": "text/html"})
    assert page.status_code == 404 and '<div id="root">' in page.text
    assert vocab_client.get("/vocab/NoSuchThing", headers={"accept": "application/json"}).json()["error"] == "unknown_term"
    assert vocab_client.get("/vocab/Sample?format=pdf").status_code == 406


def test_webhook_needs_a_valid_signature(vocab_client):
    body = json.dumps({"ref": "refs/heads/develop"}).encode()
    post = lambda sig: vocab_client.post("/vocab/_reload", content=body, headers={"content-type": "application/json", "x-hub-signature-256": sig})  # noqa: E731
    assert post("sha256=bad").status_code == 401
    assert post("sha256=" + hmac.new(b"hook-secret", body, hashlib.sha256).hexdigest()).status_code == 202


def test_serves_the_web_app_for_client_routes(vocab_client):
    for path in ["/doc", "/graph?node=x", "/auth/callback?next=%2Fdoc"]:
        res = vocab_client.get(path, headers={"accept": "text/html"})
        assert res.status_code == 200 and '<div id="root">' in res.text, path
    assert vocab_client.get("/app.js").text == "console.log(1)"
    assert "providers" in vocab_client.get("/auth/providers").json()
    assert vocab_client.get("/nope", headers={"accept": "application/json"}).status_code == 404


async def test_conditional_reload_skips_unchanged_files():
    seen: list[str | None] = []
    text = {"value": TEXT}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.headers.get("if-none-match"))
        tag = f'"{len(text["value"])}"'
        if request.headers.get("if-none-match") == tag:
            return httpx.Response(304)
        return httpx.Response(200, text=text["value"], headers={"etag": tag})

    cfg = make_config()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        vcfg = VocabConfig(file="", repo="FAIRmat-NFDI/ontology", ref="develop", path="main.ttl", base_iri="", refresh_seconds=0, webhook_secret="", html_url="", github_api_url="https://api.github.com")
        app = GitHubApp(cfg.github.__class__(**{**cfg.github.__dict__, "app_id": "", "private_key": ""}), http)
        service = VocabService(vcfg, app, http)
        first = await service.reload()
        second = await service.reload()
        assert second is first, "not rebuilt"
        assert seen == [None, f'"{len(TEXT)}"']
        text["value"] = TEXT + "\n# changed\n"
        assert (await service.reload()).etag != first.etag


def test_ready_only_when_the_vocabulary_is_loaded(make_client, vocab_client):
    assert vocab_client.get("/ready").status_code == 200
    # Source unreachable: alive (liveness) but not ready (readiness)
    broken = make_client(VOCAB_REPO="FAIRmat-NFDI/ontology", GITHUB_APP_ID="", GITHUB_APP_PRIVATE_KEY="")
    assert broken.get("/health").status_code == 200
    assert broken.get("/ready").status_code == 503
    # No vocabulary configured: ready
    assert make_client(VITE_GH_OWNER="", VOCAB_REPO="", GITHUB_PROXY_REPOS="").get("/ready").status_code == 200


async def test_a_file_that_fails_to_parse_is_fetched_and_reported_again():
    seen: list[str | None] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.headers.get("if-none-match"))
        if request.headers.get("if-none-match") == '"broken"':
            return httpx.Response(304)
        return httpx.Response(200, text="this is not turtle .", headers={"etag": '"broken"'})

    cfg = make_config()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        vcfg = VocabConfig(file="", repo="FAIRmat-NFDI/ontology", ref="develop", path="main.ttl", base_iri="", refresh_seconds=0, webhook_secret="", html_url="", github_api_url="https://api.github.com")
        app = GitHubApp(cfg.github.__class__(**{**cfg.github.__dict__, "app_id": "", "private_key": ""}), http)
        service = VocabService(vcfg, app, http)
        await service.reload()
        first_error = service.last_error
        await service.reload()
        assert first_error and service.last_error, "the error stays visible"
        assert seen == [None, None], "no conditional request for a file that never loaded"


async def test_concurrent_reloads_build_once(monkeypatch):
    import app.vocab as vocab_module

    builds = 0
    real_build = vocab_module.build_vocabulary

    def counting_build(*args, **kwargs):
        nonlocal builds
        builds += 1
        return real_build(*args, **kwargs)

    monkeypatch.setattr(vocab_module, "build_vocabulary", counting_build)
    cfg = make_config()
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(200, text=TEXT, headers={"etag": '"v1"'}))) as http:
        vcfg = VocabConfig(file="", repo="FAIRmat-NFDI/ontology", ref="develop", path="main.ttl", base_iri="", refresh_seconds=0, webhook_secret="", html_url="", github_api_url="https://api.github.com")
        app = GitHubApp(cfg.github.__class__(**{**cfg.github.__dict__, "app_id": "", "private_key": ""}), http)
        service = VocabService(vcfg, app, http)
        await asyncio.gather(service.reload(), service.reload(), service.reload())
        assert builds == 1


async def test_rendering_off_the_event_loop_matches_the_cached_result():
    iri = VOCAB.iri_of("Person")
    assert await VOCAB.render_term(iri, "owl") == VOCAB.term(iri, "owl")
    assert await VOCAB.render_whole("nt") == VOCAB.whole("nt")
