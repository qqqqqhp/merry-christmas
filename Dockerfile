# syntax=docker/dockerfile:1

# Stage 1: Bun binary matching host build architecture (zero QEMU emulation)
FROM --platform=$BUILDPLATFORM oven/bun:1.4.5-slim AS bun

# Stage 2: Build static production bundle (glibc Node 22 + Bun)
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS builder

COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun

WORKDIR /app

COPY package.json bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --ignore-scripts

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src

RUN bun run build

# Stage 3: Minimal Nginx-free static runtime powered by srvx (no frontend node_modules, non-root, port 3000)
FROM oven/bun:1.4.5-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000

RUN --mount=type=cache,target=/root/.bun/install/cache \
    BUN_INSTALL=/usr/local bun add -g srvx@1.0.8

COPY --from=builder --chown=bun:bun /app/dist ./dist

USER bun

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD ["bun", "-e", "const port = process.env.PORT || 3000; fetch(`http://127.0.0.1:${port}/`).then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1));"]

CMD ["srvx", "serve", "--prod", "--static=./dist"]
