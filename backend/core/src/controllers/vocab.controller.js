import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../lib/httpError.js';
import { FORMATS } from '../services/vocab.js';

/**
 * /vocab — the published vocabulary. One URL per term, answered in the format the client asks for:
 *
 *   GET /vocab/<Term>          Accept: text/html            → the read-only documentation page
 *                              Accept: text/turtle          → Turtle
 *                              Accept: application/ld+json  → JSON-LD
 *                              Accept: application/n-triples→ N-Triples
 *                              Accept: application/rdf+xml  → RDF/XML
 *   GET /vocab/<Term>.ttl | .jsonld | .nt | .owl | .rdf | .html   same, by extension (or ?format=ttl|jsonld|nt|owl|html)
 *   GET /vocab  ·  /vocab.ttl | .jsonld | .nt | .owl          the whole vocabulary
 *
 * A term's description holds its axioms (see services/vocab.js); unknown terms are 404 — an HTML page for browsers.
 *   GET /vocab/_status                                        what is loaded (JSON)
 *   POST /vocab/_reload                                       GitHub webhook (X-Hub-Signature-256) → reload
 *
 * Public: no login, open CORS, cacheable (ETag per loaded version), `Vary: Accept`.
 */
const NEGOTIABLE = ['text/html', 'text/turtle', 'application/ld+json', 'application/n-triples', 'application/rdf+xml', 'application/json'];
const FROM_TYPE = {
  'text/html': 'html',
  'text/turtle': 'ttl',
  'application/ld+json': 'jsonld',
  'application/json': 'jsonld',
  'application/n-triples': 'nt',
  'application/rdf+xml': 'owl',
};
/** Extension aliases (.rdf is the generic RDF/XML extension, .owl the usual one for ontologies). */
const ALIASES = { rdf: 'owl', xml: 'owl' };
const EXT = /^(?<name>.+)\.(?<ext>ttl|jsonld|nt|owl|rdf|html)$/;

export function createVocabController({ config, services, shell }) {
  const { vocab } = services;
  const base = `${config.publicUrl}/vocab`;

  function loaded() {
    const v = vocab.get();
    if (!v) throw new HttpError(503, 'vocab_loading', vocab.status().error ?? 'The vocabulary is still loading. Try again in a moment.');
    return v;
  }

  /** Format from extension, ?format=, or the Accept header (browsers get HTML). */
  function pickFormat(req, ext) {
    const given = ext ?? (typeof req.query.format === 'string' ? req.query.format : undefined);
    const wanted = given && (ALIASES[given] ?? given);
    if (wanted) {
      if (wanted === 'html' || FORMATS[wanted]) return wanted;
      throw new HttpError(406, 'unsupported_format', `Unknown format "${given}". Use ttl, jsonld, nt, owl (RDF/XML) or html.`);
    }
    const type = req.accepts(NEGOTIABLE);
    if (!type) throw new HttpError(406, 'not_acceptable', 'Available: text/html, text/turtle, application/ld+json, application/n-triples, application/rdf+xml.');
    return FROM_TYPE[type];
  }

  function commonHeaders(res, v, format, path) {
    res.setHeader('Vary', 'Accept');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('ETag', `"${v.etag}-${format}"`);
    res.setHeader(
      'Link',
      Object.values(FORMATS)
        .map((f) => `<${path}.${f.ext}>; rel="alternate"; type="${f.type}"`)
        .join(', '),
    );
  }

  async function send(req, res, { v, format, path, key, iri, meta }) {
    commonHeaders(res, v, format, path);
    if (req.fresh) return res.status(304).end();

    if (format === 'html') {
      if (shell) {
        const jsonLd = iri ? await v.term(iri, 'jsonld') : undefined;
        return res.type('html').send(
          shell.render({
            runtimeConfig: config.appRuntime,
            title: meta ? `${meta.label} · FAIRTaxonomy vocabulary` : 'FAIRTaxonomy vocabulary',
            description: meta?.description,
            alternates: Object.values(FORMATS).map((f) => ({ type: f.type, href: `${path}.${f.ext}` })),
            jsonLd,
          }),
        );
      }
      if (config.vocab.htmlBaseUrl) return res.redirect(302, `${config.vocab.htmlBaseUrl}/vocab${key ? `/${encodeURIComponent(key)}` : ''}`);
      return res.type('html').send(minimalPage(meta, path));
    }

    res.setHeader('Content-Location', `${path}.${FORMATS[format].ext}`);
    const body = iri ? await v.term(iri, format) : await v.whole(format);
    return res.type(FORMATS[format].type).send(body);
  }

  return {
    async whole(req, res) {
      const v = loaded();
      await send(req, res, { v, format: pickFormat(req, req.params.ext), path: base });
    },

    async term(req, res) {
      const v = loaded();
      const m = EXT.exec(req.params.name);
      const key = m ? m.groups.name : req.params.name;
      const iri = v.iriOf(key);
      if (!iri) {
        const message = `"${key}" is not a term of this vocabulary.`;
        // Browsers get a page (the app shows its own "not found"); machines get JSON.
        if (!m && req.accepts(['application/json', 'text/html']) === 'text/html') {
          res.status(404).setHeader('Vary', 'Accept');
          if (shell) return res.type('html').send(shell.render({ runtimeConfig: config.appRuntime, title: 'Not found · FAIRTaxonomy vocabulary', description: message }));
          return res.type('html').send(minimalPage({ label: 'Not found', description: message }, base));
        }
        throw new HttpError(404, 'unknown_term', message);
      }
      await send(req, res, { v, format: pickFormat(req, m?.groups.ext), path: `${base}/${encodeURIComponent(key)}`, key, iri, meta: v.meta(iri) });
    },

    status(_req, res) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.json(vocab.status());
    },

    /** GitHub webhook (push / release): verified with VOCAB_WEBHOOK_SECRET, then reloads in the background. */
    reload(req, res) {
      const secret = config.vocab.webhookSecret;
      if (!secret) throw new HttpError(404, 'not_found', 'Webhook reload is not configured (VOCAB_WEBHOOK_SECRET).');
      const given = Buffer.from(String(req.headers['x-hub-signature-256'] ?? ''));
      const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(req.rawBody ?? Buffer.alloc(0)).digest('hex')}`);
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new HttpError(401, 'bad_signature', 'Invalid webhook signature.');
      void vocab.reload();
      res.status(202).json({ reloading: true });
    },
  };
}

/** Plain page when no web app is served and no HTML URL is configured. */
function minimalPage(meta, path) {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const title = meta?.label ?? 'FAIRTaxonomy vocabulary';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title></head><body>
<h1>${esc(title)}</h1>${meta?.iri ? `<p><code>${esc(meta.iri)}</code></p>` : ''}${meta?.description ? `<p>${esc(meta.description)}</p>` : ''}
<p>Download: ${Object.values(FORMATS)
    .map((f) => `<a href="${esc(path)}.${f.ext}">${f.ext}</a>`)
    .join(' · ')}</p></body></html>`;
}
