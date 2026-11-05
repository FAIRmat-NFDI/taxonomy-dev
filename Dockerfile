# FAIRTaxonomy: one image, the web app (static build) served by the core API (Express).
#   docker build -t fairtaxonomy .
#   docker run --rm -p 4000:4000 --env-file backend/core/.env -e STATIC_DIR=/app/public fairtaxonomy
# Configuration is runtime-only (env vars, see charts/fairtaxonomy/README.md): the same image works for
# any repository, branch or domain. Nothing secret is baked in.

# ── 1. Build the web app ─────────────────────────────────────────────────────
FROM node:22-alpine AS app
WORKDIR /src/app
COPY app/package.json app/package-lock.json ./
RUN npm ci
COPY app/ ./
# Served from / by core; API on the same origin. Repository / branch come at runtime (window.__FAIRTAXONOMY__).
ENV VITE_BASE=/ \
    VITE_API_BASE_URL=/
RUN npm run build

# ── 2. Core production dependencies ──────────────────────────────────────────
FROM node:22-alpine AS core
WORKDIR /src/core
COPY backend/core/package.json backend/core/package-lock.json ./
RUN npm ci --omit=dev

# ── 3. Runtime ───────────────────────────────────────────────────────────────
FROM node:22-alpine
ENV NODE_ENV=production \
    PORT=4000 \
    STATIC_DIR=/app/public
WORKDIR /app
COPY --from=core /src/core/node_modules ./node_modules
COPY backend/core/package.json ./
COPY backend/core/src ./src
COPY --from=app /src/app/dist ./public
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:4000/health >/dev/null || exit 1
CMD ["node", "src/server.js"]
