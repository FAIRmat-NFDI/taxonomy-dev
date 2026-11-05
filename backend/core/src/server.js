import { createApp } from './app.js';
import { loadConfig, loadDotEnv } from './config.js';
import { createServices } from './services/index.js';

loadDotEnv();
const config = loadConfig();
const services = createServices(config);
const app = createApp(config, { services });
if (services.vocab.enabled) services.vocab.start();

const server = app.listen(config.port, () => {
  const providers = [config.github.clientId && 'github', ...config.oidc.map((p) => p.id)].filter(Boolean);
  console.log(`FAIRTaxonomy backend on ${config.publicUrl}`);
  console.log(`  login providers: ${providers.join(', ') || '(none configured)'}`);
  console.log(`  password login:  ${config.passwordProvider ?? '(off)'}`);
  console.log(`  registration:    ${config.registrationProvider ?? '(off)'}`);
  console.log(`  GitHub proxy:    ${config.github.appId ? config.github.proxyRepos.join(', ') || '(no repos allowed)' : '(off — no GitHub App key)'}`);
  console.log(`  frontend origins: ${config.frontendOrigins.join(', ')}`);
  console.log(`  vocabulary:       ${config.vocab.file || (config.vocab.repo ? `${config.vocab.repo}@${config.vocab.ref}:${config.vocab.path}` : '(off)')}`);
  console.log(`  web app:          ${config.staticDir || '(not served here)'}`);
});

// Kubernetes / Docker stop: finish open requests, then exit (stateless — nothing to flush).
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    services.vocab.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
