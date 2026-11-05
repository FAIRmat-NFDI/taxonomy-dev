import express from 'express';
import { createAuthController } from './controllers/auth.controller.js';
import { createGitHubController } from './controllers/github.controller.js';
import { createVocabController } from './controllers/vocab.controller.js';
import { loadAppShell } from './lib/appShell.js';
import { cors } from './middleware/cors.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { authRoutes } from './routes/auth.routes.js';
import { githubRoutes } from './routes/github.routes.js';
import { vocabRoutes } from './routes/vocab.routes.js';
import { createServices } from './services/index.js';

/**
 * MVC wiring:  routes/ (URL → controller)  ·  controllers/ (HTTP in/out)  ·  services/ (logic + external APIs).
 * Views are JSON responses, redirects and (for /vocab and the served web app) HTML.
 *
 *   /health · /auth/* · /github/*   API (as before)
 *   /vocab, /vocab/*                 the published vocabulary (public)
 *   everything else (GET, HTML)      the web app, when STATIC_DIR is set (single-domain / Helm deployments)
 */
export function createApp(config, { fetchImpl = fetch, services: given } = {}) {
  const services = given ?? createServices(config, fetchImpl);
  const shell = loadAppShell(config.staticDir);
  const auth = createAuthController({ config, services });
  const github = createGitHubController({ services });
  const vocab = createVocabController({ config, services, shell });

  const app = express();
  app.set('trust proxy', 1); // a reverse proxy / ingress terminates TLS in front of the app
  app.disable('x-powered-by');
  app.use(cors(config.frontendOrigins));
  // Keep the raw body too: the vocab webhook signature is computed over it.
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => (req.rawBody = buf) }));

  app.get('/health', (_req, res) => res.json({ ok: true, vocab: services.vocab.status().ready }));
  app.use('/auth', authRoutes(auth, services.tokens, config));
  app.use('/github', githubRoutes(github, services.tokens));
  app.get('/vocab.:ext', vocab.whole);
  app.use('/vocab', vocabRoutes(vocab));

  if (shell) {
    app.use(express.static(config.staticDir, { index: false, maxAge: '1h' }));
    // Client-side routes (/doc, /graph, /auth/callback, …): the app shell with the runtime config.
    app.get(/.*/, (req, res, next) => {
      if (!req.accepts('html')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').send(shell.render({ runtimeConfig: config.appRuntime }));
    });
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
