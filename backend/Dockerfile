# syntax=docker/dockerfile:1

# ---- deps: cached unless the lockfile changes ----
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
ENV HUSKY=0
RUN npm ci --no-audit --no-fund

# ---- build: compile TypeScript, then drop dev dependencies ----
FROM deps AS build
COPY . .
RUN npm run build && npm prune --omit=dev

# ---- runtime: compiled JS + production deps only, run as non-root ----
FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/migrations ./migrations
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
# Migrations run as a separate one-shot job (see docker-compose.yml), not on every
# replica start, so scaling the API out never races schema changes.
CMD ["node", "dist/server.js"]
