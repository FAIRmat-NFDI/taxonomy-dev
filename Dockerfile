# FAIRTaxonomy image: the built web app served by the FastAPI backend. All settings come from env vars at runtime.

# 1. Build the web app
FROM node:22-alpine AS app
WORKDIR /src/app
COPY app/package.json app/package-lock.json ./
RUN npm ci
COPY app/ ./
ENV VITE_BASE=/ VITE_API_BASE_URL=/
RUN npm run build

# 2. Backend + the built app
FROM python:3.12-slim
WORKDIR /app
COPY backend/core/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/core/app ./app
COPY --from=app /src/app/dist ./public
ENV APP_ENV=production PORT=4000 STATIC_DIR=/app/public
RUN useradd --uid 1000 --no-create-home app
USER 1000
EXPOSE 4000
CMD ["sh", "-c", "uvicorn app.main:create_app --factory --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips '*'"]
