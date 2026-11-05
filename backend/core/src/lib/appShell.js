import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The built web app's index.html, served by this server (Helm / single-domain deployments).
 * Before sending it, the server adds:
 *  - the runtime configuration (public values only) as `window.__FAIRTAXONOMY__`, so one image works
 *    for any repository / branch without rebuilding;
 *  - for /vocab pages: title, description, alternate links (Turtle, JSON-LD) and the term as JSON-LD,
 *    so search engines and link previews see real content.
 */
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** JSON inside <script>: no "</script>" breakouts. */
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export function loadAppShell(staticDir) {
  if (!staticDir) return null;
  const template = readFileSync(join(staticDir, 'index.html'), 'utf8');

  return {
    /** index.html with runtime config and optional page metadata. */
    render({ runtimeConfig = {}, title, description, alternates = [], jsonLd } = {}) {
      const head = [
        `<script>window.__FAIRTAXONOMY__=${scriptJson(runtimeConfig)};</script>`,
        description && `<meta name="description" content="${escapeHtml(description)}">`,
        ...alternates.map((a) => `<link rel="alternate" type="${escapeHtml(a.type)}" href="${escapeHtml(a.href)}">`),
        jsonLd && `<script type="application/ld+json">${jsonLd.replace(/</g, '\\u003c')}</script>`,
      ]
        .filter(Boolean)
        .join('\n    ');
      let html = template.replace('</head>', `    ${head}\n  </head>`);
      if (title) html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`);
      return html;
    },
  };
}
