"""The published vocabulary (/vocab): one version of the ontology file, parsed once and kept in memory.

  source   VOCAB_FILE (a local file), or VOCAB_REPO + VOCAB_REF + VOCAB_PATH on GitHub
           (through the GitHub App when configured — works for private repositories —, else raw.githubusercontent.com)
  reload   every VOCAB_REFRESH_SECONDS (a conditional request: an unchanged file costs nothing, so every replica
           stays in step) and on a signed GitHub webhook (POST /vocab/_reload)

A term's description = its axioms as the OWL API defines them (what Protégé shows for a class), not everything
that merely mentions it: its own triples plus the anonymous structures they point to, symmetric axioms written on
the other side (Y equivalentClass / disjointWith / inverseOf / sameAs … X), n-ary axioms listing it
(AllDisjointClasses, AllDifferent, …), annotations on its axioms and negative property assertions about it."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx
from rdflib import BNode, Graph, URIRef
from rdflib.namespace import OWL, RDF, RDFS, SKOS, DCTERMS

from .config import VocabConfig
from .github import USER_AGENT, GitHubApp

log = logging.getLogger("vocab")

# Media types served, by short name.
FORMATS = {
    "ttl": {"type": "text/turtle", "ext": "ttl", "rdflib": "turtle"},
    "jsonld": {"type": "application/ld+json", "ext": "jsonld", "rdflib": "json-ld"},
    "nt": {"type": "application/n-triples", "ext": "nt", "rdflib": "nt"},
    "owl": {"type": "application/rdf+xml", "ext": "owl", "rdflib": "xml"},
}

LABELS = [SKOS.prefLabel, RDFS.label]
DESCRIPTIONS = [SKOS.definition, RDFS.comment, DCTERMS.description]
# Axioms that hold for both sides, wherever they are written.
SYMMETRIC = [OWL.equivalentClass, OWL.disjointWith, OWL.equivalentProperty, OWL.propertyDisjointWith, OWL.inverseOf, OWL.sameAs, OWL.differentFrom]
# n-ary axioms: [] a owl:AllDisjointClasses ; owl:members ( … )
NARY_TYPES = {OWL.AllDisjointClasses, OWL.AllDisjointProperties, OWL.AllDifferent}
NARY_LISTS = [OWL.members, OWL.distinctMembers]


def content_hash(text: str) -> str:
    """Version tag of a file's text (the public ETag of /vocab)."""
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def _namespace_of(iri: str) -> str:
    return iri[: max(iri.rfind("#"), iri.rfind("/")) + 1]


def embed_blank_nodes(doc: Any) -> Any:
    """Compacted JSON-LD: blank nodes referenced once are moved inside the node that uses them."""
    if isinstance(doc, list):
        doc = {"@graph": doc}
    context = doc.get("@context")
    nodes = doc.get("@graph", [{k: v for k, v in doc.items() if k != "@context"}])
    by_id = {n["@id"]: n for n in nodes if isinstance(n.get("@id"), str) and n["@id"].startswith("_:")}
    is_ref = lambda v: isinstance(v, dict) and list(v) == ["@id"] and isinstance(v["@id"], str)  # noqa: E731
    refs: dict[str, int] = {}

    def count(value: Any) -> None:
        if isinstance(value, list):
            for v in value:
                count(v)
        elif isinstance(value, dict):
            if is_ref(value) and value["@id"] in by_id:
                refs[value["@id"]] = refs.get(value["@id"], 0) + 1
            for k, v in value.items():
                if k != "@id":
                    count(v)

    for n in nodes:
        count(n)
    embedded: set[str] = set()

    def embed(value: Any, stack: frozenset[str]) -> Any:
        if isinstance(value, list):
            return [embed(v, stack) for v in value]
        if not isinstance(value, dict):
            return value
        if is_ref(value) and refs.get(value["@id"]) == 1 and value["@id"] not in stack:
            node_id = value["@id"]
            embedded.add(node_id)
            rest = {k: v for k, v in by_id[node_id].items() if k != "@id"}
            return embed(rest, stack | {node_id})
        return {k: (v if k == "@id" else embed(v, stack)) for k, v in value.items()}

    result = [embed(n, frozenset({n.get("@id", "")})) for n in nodes]
    result = [r for r, n in zip(result, nodes) if n.get("@id") not in embedded]
    out: dict[str, Any] = {"@context": context} if context else {}
    return out | result[0] if len(result) == 1 else out | {"@graph": result}


@dataclass
class Vocabulary:
    """The in-memory index of one version of the file."""

    text: str
    graph: Graph
    base_iri: str
    ontology: str | None
    source: dict[str, str]
    prefixes: dict[str, str]
    etag: str
    loaded_at: str
    terms: dict[str, str]  # local name → IRI
    _cache: dict[tuple[str, str], str] = field(default_factory=dict)

    @property
    def triple_count(self) -> int:
        return len(self.graph)

    def iri_of(self, local: str) -> str | None:
        return self.terms.get(local)

    def _first(self, iri: str, predicates: list[URIRef]) -> str | None:
        for p in predicates:
            objects = list(self.graph.objects(URIRef(iri), p))
            best = next((o for o in objects if getattr(o, "language", None) == "en"), None) or next(
                (o for o in objects if not getattr(o, "language", None)), None
            ) or (objects[0] if objects else None)
            if best is not None:
                return str(best)
        return None

    def meta(self, iri: str) -> dict[str, Any]:
        return {"iri": iri, "label": self._first(iri, LABELS) or iri[len(self.base_iri) :], "description": self._first(iri, DESCRIPTIONS)}

    def describe(self, iri: str) -> Graph:
        """The axioms of one entity (see the module comment)."""
        g = self.graph
        node = URIRef(iri)
        out = Graph(bind_namespaces="none")
        visited: set[BNode] = set()

        def closure(subject: Any) -> None:
            for s, p, o in g.triples((subject, None, None)):
                out.add((s, p, o))
                if isinstance(o, BNode) and o not in visited:
                    visited.add(o)
                    closure(o)

        def add_axiom(blank: BNode) -> None:
            if blank not in visited:
                visited.add(blank)
                closure(blank)

        def top_level(blank: BNode) -> bool:
            return next(g.subjects(None, blank), None) is None

        def list_head(cell: Any) -> Any:
            seen: set[Any] = set()
            while (prev := next(g.subjects(RDF.rest, cell), None)) is not None and prev not in seen:
                seen.add(prev)
                cell = prev
            return cell

        closure(node)
        for p in SYMMETRIC:
            for s in g.subjects(p, node):
                if isinstance(s, BNode):
                    if top_level(s):
                        add_axiom(s)  # e.g. a GCI: [ restriction ] equivalentClass X
                else:
                    out.add((s, p, node))
        for cell in g.subjects(RDF.first, node):
            head = list_head(cell)
            for p in NARY_LISTS:
                for axiom in g.subjects(p, head):
                    if any(t in NARY_TYPES for t in g.objects(axiom, RDF.type)):
                        add_axiom(axiom)
        for p in (OWL.annotatedSource, OWL.sourceIndividual):
            for axiom in g.subjects(p, node):
                if isinstance(axiom, BNode):
                    add_axiom(axiom)
        # Annotations on symmetric axioms written on the other side (Y disjointWith X, annotated on Y)
        for axiom in g.subjects(OWL.annotatedTarget, node):
            if isinstance(axiom, BNode) and g.value(axiom, OWL.annotatedProperty) in SYMMETRIC:
                add_axiom(axiom)
        return out

    def _serialize(self, graph: Graph, fmt: str) -> str:
        if fmt == "jsonld":
            context = {p: ns for p, ns in self.prefixes.items() if p}  # JSON-LD terms cannot be empty
            data = json.loads(graph.serialize(format="json-ld", context=context, auto_compact=True))
            return json.dumps(embed_blank_nodes(data), indent=2, ensure_ascii=False)
        for prefix, ns in self.prefixes.items():
            graph.bind(prefix, ns, override=True, replace=True)
        return graph.serialize(format=FORMATS[fmt]["rdflib"])

    async def render_term(self, iri: str, fmt: str) -> str:
        """Like term(), but a cache miss is serialized in a worker thread (never blocks the event loop)."""
        return self._cache.get((iri, fmt)) or await asyncio.to_thread(self.term, iri, fmt)

    async def render_whole(self, fmt: str) -> str:
        """Like whole(), off the event loop on a cache miss."""
        return self.text if fmt == "ttl" else self._cache.get(("*", fmt)) or await asyncio.to_thread(self.whole, fmt)

    def term(self, iri: str, fmt: str) -> str:
        key = (iri, fmt)
        if key not in self._cache:
            self._cache[key] = self._serialize(self.describe(iri), fmt)
        return self._cache[key]

    def whole(self, fmt: str) -> str:
        """The whole file in a format (Turtle = as published)."""
        if fmt == "ttl":
            return self.text
        key = ("*", fmt)
        if key not in self._cache:
            self._cache[key] = self._serialize(self.graph, fmt)
        return self._cache[key]


def build_vocabulary(text: str, base_iri: str = "", source: dict[str, str] | None = None) -> Vocabulary:
    graph = Graph(bind_namespaces="none")
    graph.parse(data=text, format="turtle")
    prefixes = {p: str(ns) for p, ns in graph.namespaces()}

    if not base_iri:  # most common namespace of the typed IRIs: the vocabulary's own
        counts: dict[str, int] = {}
        for s in graph.subjects(RDF.type, None):
            if isinstance(s, URIRef):
                ns = _namespace_of(str(s))
                counts[ns] = counts.get(ns, 0) + 1
        base_iri = max(counts, key=counts.get) if counts else ""

    terms: dict[str, str] = {}
    for s in set(graph.subjects()):
        iri = str(s)
        if isinstance(s, URIRef) and iri.startswith(base_iri):
            local = iri[len(base_iri) :]
            if local and "/" not in local and "#" not in local:
                terms[local] = iri

    ontology = next(graph.subjects(RDF.type, OWL.Ontology), None)
    return Vocabulary(
        text=text,
        graph=graph,
        base_iri=base_iri,
        ontology=str(ontology) if ontology is not None else None,
        source=source or {},
        prefixes=prefixes,
        etag=content_hash(text),
        loaded_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        terms=terms,
    )


class VocabService:
    """Loads (and periodically reloads) the vocabulary from its source."""

    def __init__(self, cfg: VocabConfig, github_app: GitHubApp, http: httpx.AsyncClient):
        self.cfg = cfg
        self.github_app = github_app
        self.http = http
        self.enabled = bool(cfg.file or cfg.repo)
        self.current: Vocabulary | None = None
        self.last_error: str | None = None
        self._remote_etag: str | None = None  # ETag of the last file that loaded successfully
        self._lock = asyncio.Lock()  # one reload at a time (timer and webhook can overlap)
        self._task: asyncio.Task[None] | None = None

    async def _fetch_text(self) -> tuple[str | None, str | None]:
        """(text, ETag), or (None, None) when the file has not changed since the last good load (HTTP 304)."""
        cfg = self.cfg
        if cfg.file:
            return Path(cfg.file).read_text(), None
        owner, name = cfg.repo.split("/", 1)
        headers = {"User-Agent": USER_AGENT}
        if self._remote_etag and self.current:
            headers["If-None-Match"] = self._remote_etag
        if self.github_app.configured:
            token = await self.github_app.installation_token(owner, name)
            url = f"{cfg.github_api_url}/repos/{owner}/{name}/contents/{quote(cfg.path)}?ref={quote(cfg.ref, safe='')}"
            res = await self.http.get(url, headers=headers | {"Accept": "application/vnd.github.raw", "Authorization": f"Bearer {token}"})
        else:
            res = await self.http.get(f"https://raw.githubusercontent.com/{owner}/{name}/{quote(cfg.ref, safe='')}/{quote(cfg.path)}", headers=headers)
        if res.status_code == 304:
            return None, None
        if res.is_error:
            host = "GitHub" if self.github_app.configured else "raw.githubusercontent.com"
            raise RuntimeError(f"{host} returned {res.status_code} for {cfg.repo}@{cfg.ref}:{cfg.path}")
        return res.text, res.headers.get("etag")

    async def reload(self) -> Vocabulary | None:
        async with self._lock:
            try:
                text, etag = await self._fetch_text()
                if text is None:  # 304: same file as the last good load
                    return self.current
                if not (self.current and self.current.etag == content_hash(text)):
                    cfg = self.cfg
                    source = {"file": cfg.file} if cfg.file else {"repo": cfg.repo, "ref": cfg.ref, "path": cfg.path}
                    self.current = await asyncio.to_thread(build_vocabulary, text, cfg.base_iri, source)
                    log.info("[vocab] loaded %s triples, %s terms (%s)", self.current.triple_count, len(self.current.terms), self.current.etag)
                # Remember the ETag only now: a file that failed to parse is downloaded (and reported) again next time.
                self._remote_etag = etag
                self.last_error = None
            except Exception as e:  # keep serving the last good version
                self.last_error = str(e)
                log.error("[vocab] reload failed: %s", e)
            return self.current

    def status(self) -> dict[str, Any]:
        v = self.current
        return {
            "ready": v is not None,
            "source": v.source if v else None,
            "baseIri": v.base_iri if v else None,
            "ontology": v.ontology if v else None,
            "loadedAt": v.loaded_at if v else None,
            "etag": v.etag if v else None,
            "triples": v.triple_count if v else None,
            "terms": len(v.terms) if v else None,
            "error": self.last_error,
        }

    async def _loop(self) -> None:
        await self.reload()
        while self.cfg.refresh_seconds > 0:
            await asyncio.sleep(self.cfg.refresh_seconds)
            await self.reload()

    def start(self) -> None:
        self._task = asyncio.create_task(self._loop())

    def stop(self) -> None:
        if self._task:
            self._task.cancel()
