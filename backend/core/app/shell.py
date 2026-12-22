"""The built web app's index.html, served by this server (the image). Before sending it the server adds
the runtime configuration (public values only) as `window.__FAIRTAXONOMY__` from /runtime-config.js — one image
works for any repository and branch; an external script, so the Content-Security-Policy allows no inline
scripts — and, for /vocab pages, title, description, alternate links and the term as JSON-LD (a data block)."""

from __future__ import annotations

import html
import json
import re
from pathlib import Path
from typing import Any


def _script_json(value: Any) -> str:
    """JSON inside <script>: no '</script>' breakouts."""
    return json.dumps(value).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


class AppShell:
    def __init__(self, static_dir: str):
        self.static_dir = Path(static_dir).resolve()
        self.template = (self.static_dir / "index.html").read_text()

    @staticmethod
    def config_script(runtime_config: dict[str, str]) -> str:
        """/runtime-config.js"""
        return f"window.__FAIRTAXONOMY__={_script_json(runtime_config)};\n"

    def render(
        self,
        title: str | None = None,
        description: str | None = None,
        alternates: list[dict[str, str]] | None = None,
        json_ld: str | None = None,
    ) -> str:
        head = ['<script src="/runtime-config.js"></script>']  # classic script: runs before the (deferred) app module
        if description:
            head.append(f'<meta name="description" content="{html.escape(description)}">')
        for a in alternates or []:
            head.append(f'<link rel="alternate" type="{html.escape(a["type"])}" href="{html.escape(a["href"])}">')
        if json_ld:
            safe = json_ld.replace("<", "\\u003c")
            head.append(f'<script type="application/ld+json">{safe}</script>')
        page = self.template.replace("</head>", "    " + "\n    ".join(head) + "\n  </head>", 1)
        if title:
            page = re.sub(r"<title>[^<]*</title>", f"<title>{html.escape(title)}</title>", page, count=1)
        return page

    def file(self, path: str) -> Path | None:
        """A file of the built app (never outside the folder, never index.html: that is the shell)."""
        target = (self.static_dir / path.lstrip("/")).resolve()
        if target.is_file() and target.is_relative_to(self.static_dir) and target.name != "index.html":
            return target
        return None
