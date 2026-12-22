# FAIRTaxonomy image: the built web app served by the FastAPI backend. All settings come from env vars at runtime.

# 1. Build the web app
FROM node:22-alpine AS app
WORKDIR /src/app
COPY app/package.json app/package-lock.json ./
RUN npm ci
COPY app/ ./
ENV VITE_BASE=/ VITE_API_BASE_URL=/
RUN npm run build

# 2. Backend (uv, locked dependencies) + the built app
FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_NO_CACHE=1 PYTHONDONTWRITEBYTECODE=1
COPY backend/core/pyproject.toml backend/core/uv.lock backend/core/.python-version ./
RUN uv sync --frozen --no-dev
COPY backend/core/app ./app
COPY --from=app /src/app/dist ./public
ENV APP_ENV=production PORT=4000 STATIC_DIR=/app/public PATH="/app/.venv/bin:$PATH"
RUN useradd --uid 1000 --no-create-home app
USER 1000
EXPOSE 4000
# exec: uvicorn becomes PID 1 and receives SIGTERM directly (graceful shutdown)
CMD ["sh", "-c", "exec uvicorn app.main:create_app --factory --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips '*'"]
