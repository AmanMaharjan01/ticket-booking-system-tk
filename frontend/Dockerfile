# syntax=docker/dockerfile:1

# ---- deps: install once, cached unless the lockfile changes ----
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Husky lives at the repo root; skip git hooks inside the image.
ENV HUSKY=0
RUN npm ci --no-audit --no-fund

# ---- build: compile the static bundle ----
FROM deps AS build
# Vite inlines VITE_* vars at build time, so the API URL is a build arg.
ARG VITE_API_BASE_URL=http://localhost:4000/api
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
COPY . .
RUN npm run build

# ---- runtime: static files on nginx, no Node or source code ----
FROM nginx:1.29-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/healthz || exit 1
