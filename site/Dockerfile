# syntax=docker/dockerfile:1

# ---- Stage 1: build ----
FROM node:22-bookworm-slim AS builder
WORKDIR /app

# Install all dependencies (incl. dev) for the build.
COPY package.json package-lock.json ./
RUN npm ci

# Build the app. Courses are NOT in the build context (see .dockerignore /
# build context note) and the listing pages are force-dynamic, so the build
# does not read or bake in any course content.
COPY . .
RUN npm run build

# ---- Stage 2: runtime ----
FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV COURSES_DIR=/courses

# Production dependencies only (next start needs next + runtime deps, not the
# build/test tooling).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Built output + assets + runtime config.
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/next.config.ts ./next.config.ts

# Run as the image's built-in non-root user.
USER node

EXPOSE 3000
# Invoke next directly (not via `npm run start`) so SIGTERM reaches it and
# `docker stop` shuts the server down gracefully instead of waiting for timeout.
CMD ["node_modules/.bin/next", "start"]
