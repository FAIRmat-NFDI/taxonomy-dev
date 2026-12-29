"""All configuration comes from environment variables (`.env` locally, the Helm chart's ConfigMap and Secret
in production). Nothing else reads os.environ."""

from __future__ import annotations

import os
import re
import secrets
import subprocess
from dataclasses import dataclass, field
from pathlib import Path


def _list(value: str | None) -> list[str]:
    return [s.strip() for s in (value or "").split(",") if s.strip()]


def _strip_slash(url: str) -> str:
    return url.rstrip("/")


def _origin(url: str) -> str:
    m = re.match(r"^(https?://[^/]+)", url, re.I)
    return m.group(1).lower() if m else url.lower()


def repository_from_git(cwd: str | None = None) -> str:
    """'owner/repo' of the git remote 'origin' on GitHub, else '' (local development default only)."""
    try:
        url = subprocess.run(
            ["git", "config", "--get", "remote.origin.url"], cwd=cwd, capture_output=True, text=True, check=False
        ).stdout.strip()
    except OSError:
        return ""
    m = re.search(r"github\.com[:/]([^/]+)/([^/]+?)(\.git)?$", url)
    return f"{m.group(1)}/{m.group(2)}" if m else ""


def _read_private_key(env: dict[str, str]) -> str:
    if env.get("GITHUB_APP_PRIVATE_KEY"):
        return env["GITHUB_APP_PRIVATE_KEY"].replace("\\n", "\n")
    path = env.get("GITHUB_APP_PRIVATE_KEY_FILE")
    if path and Path(path).is_file():
        return Path(path).read_text()
    return ""


# Public settings the served web app reads at runtime (window.__FAIRTAXONOMY__). Never secrets.
APP_RUNTIME_KEYS = [
    "VITE_GH_OWNER",
    "VITE_GH_REPO",
    "VITE_GH_BRANCH",
    "VITE_ONTOLOGY_PATH",
    "VITE_PROTECTED_BRANCHES_PUBLIC",
    "VITE_USE_DEFAULT_PRESET",
    "VITE_GH_ISSUES_OWNER",
    "VITE_GH_ISSUES_REPO",
    "VITE_API_BASE_URL",
    "VITE_APP_TITLE",  # branding: title, logo (/branding/… or https URL), About link, colours, font
    "VITE_LOGO_URL",
    "VITE_ABOUT_URL",
    "VITE_PRIMARY_COLOR",
    "VITE_SECONDARY_COLOR",
    "VITE_FONT_FAMILY",
]


@dataclass(frozen=True)
class GitHubConfig:
    api_url: str
    web_url: str
    client_id: str  # GitHub App OAuth: "Sign in with GitHub"
    client_secret: str
    app_id: str  # GitHub App identity: installation tokens for the proxy and /vocab
    private_key: str
    proxy_repos: list[str]  # "owner/repo" the server may access (lower-case)


@dataclass(frozen=True)
class VocabConfig:
    file: str  # local file (wins over the repository)
    repo: str  # "owner/repo" holding the ontology
    ref: str  # branch or tag published
    path: str
    base_iri: str  # namespace whose terms get /vocab/<name> ('' = auto)
    refresh_seconds: int  # conditional check interval; 0 = start + webhook only
    webhook_secret: str  # GitHub webhook secret for POST /vocab/_reload
    html_url: str  # without STATIC_DIR: where browsers are sent for the HTML page
    github_api_url: str


@dataclass(frozen=True)
class Config:
    port: int
    production: bool
    public_url: str
    frontend_origins: list[str]
    static_dir: str
    app_runtime: dict[str, str]
    session_secret: str
    session_ttl_seconds: int
    github: GitHubConfig
    vocab: VocabConfig
    branding_dir: str = ""  # optional folder of logo files served at /branding/
    warnings: list[str] = field(default_factory=list)


def load_config(env: dict[str, str] | None = None) -> Config:
    env = dict(os.environ if env is None else env)
    warnings: list[str] = []
    port = int(env.get("PORT", "4000"))
    production = env.get("APP_ENV", "").lower() == "production"

    session_secret = env.get("SESSION_SECRET", "")
    # Secure by default: production never runs with a generated or short secret.
    if production and len(session_secret) < 32:
        raise ValueError("SESSION_SECRET (>= 32 characters) is required when APP_ENV=production.")
    if not session_secret:
        session_secret = secrets.token_hex(32)
        warnings.append("SESSION_SECRET not set — using a random one (all sessions end on restart).")

    public_url = _strip_slash(env.get("PUBLIC_URL") or f"http://localhost:{port}")
    static_dir = env.get("STATIC_DIR", "")
    # Development default: the Vite dev server. Serving the app itself needs no other origin.
    origins = [_strip_slash(o).lower() for o in _list(env.get("FRONTEND_ORIGINS") or ("" if static_dir else "http://localhost:5173"))]
    if static_dir:
        origins.append(_origin(public_url))
    # Fallback: the vocabulary's repository (the code itself is on GitLab, so the git remote rarely helps).
    proxy_repos = [r.lower() for r in _list(env.get("GITHUB_PROXY_REPOS") or env.get("VOCAB_REPO") or repository_from_git())]

    runtime = {k: env[k] for k in APP_RUNTIME_KEYS if k in env}
    if static_dir and "VITE_API_BASE_URL" not in runtime:
        runtime["VITE_API_BASE_URL"] = "/"

    github_api = _strip_slash(env.get("GITHUB_API_URL") or "https://api.github.com")
    default_repo = (
        f"{env['VITE_GH_OWNER']}/{env['VITE_GH_REPO']}" if env.get("VITE_GH_OWNER") and env.get("VITE_GH_REPO") else (proxy_repos[0] if proxy_repos else "")
    )
    return Config(
        port=port,
        production=production,
        public_url=public_url,
        frontend_origins=list(dict.fromkeys(origins)),
        static_dir=static_dir,
        branding_dir=env.get("BRANDING_DIR", ""),
        app_runtime=runtime,
        session_secret=session_secret,
        session_ttl_seconds=int(env.get("SESSION_TTL_SECONDS", str(8 * 3600))),
        github=GitHubConfig(
            api_url=github_api,
            web_url=_strip_slash(env.get("GITHUB_WEB_URL") or "https://github.com"),
            client_id=env.get("GITHUB_CLIENT_ID", ""),
            client_secret=env.get("GITHUB_CLIENT_SECRET", ""),
            app_id=env.get("GITHUB_APP_ID", ""),
            private_key=_read_private_key(env),
            proxy_repos=proxy_repos,
        ),
        vocab=VocabConfig(
            file=env.get("VOCAB_FILE", ""),
            repo=env.get("VOCAB_REPO") or default_repo,
            ref=env.get("VOCAB_REF") or env.get("VITE_GH_BRANCH") or "main",
            path=env.get("VOCAB_PATH") or env.get("VITE_ONTOLOGY_PATH") or "main.ttl",
            base_iri=env.get("VOCAB_BASE_IRI", ""),
            refresh_seconds=int(env.get("VOCAB_REFRESH_SECONDS", "60")),
            webhook_secret=env.get("VOCAB_WEBHOOK_SECRET", ""),
            html_url=_strip_slash(env.get("VOCAB_HTML_URL", "")),
            github_api_url=github_api,
        ),
        warnings=warnings,
    )
