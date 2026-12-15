FROM scratch AS sources
COPY LICENSE THIRD_PARTY_NOTICES.md ./
COPY licenses/ licenses/
COPY packages/shared/ packages/shared/
COPY scripts/ scripts/
COPY apps/web/next.config.ts apps/web/postcss.config.mjs apps/web/tsconfig.json apps/web/
COPY apps/web/drizzle/ apps/web/drizzle/
COPY apps/web/scripts/ apps/web/scripts/
COPY apps/web/src/ apps/web/src/
COPY apps/web/public/atlas/ apps/web/public/atlas/
COPY apps/web/public/bench/ apps/web/public/bench/
COPY apps/web/public/jimi/ apps/web/public/jimi/
COPY apps/web/public/*.txt apps/web/public/*.svg apps/web/public/
COPY apps/web/public/downloads/jimi-release.json apps/web/public/downloads/

FROM node:24-bookworm-slim AS builder
WORKDIR /build
ENV PATH="/opt/pnpm/bin:$PATH" NEXT_TELEMETRY_DISABLED=1

# Optional proxy CA only exists during dependency installation.
RUN --mount=type=secret,id=registry_ca \
    set -eu; export NODE_USE_ENV_PROXY=1; \
    if [ -f /run/secrets/registry_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/registry_ca; fi; \
    npm install -g --prefix /opt/pnpm pnpm@12.21.0 --ignore-scripts --no-audit --no-fund

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/desktop/package.json apps/desktop/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=secret,id=registry_ca \
    --mount=type=cache,id=emimap-pnpm12,target=/pnpm-store \
    set -eu; export NODE_USE_ENV_PROXY=1; \
    if [ -f /run/secrets/registry_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/registry_ca; fi; \
    pnpm install --frozen-lockfile --store-dir=/pnpm-store

# Keep a single layer with the full dependency tree, even on VFS based builders.
RUN --mount=type=bind,from=sources,target=/sources \
    cp -R /sources/. . && EMIMAP_STANDALONE=1 pnpm build \
    && node scripts/assemble-runtime.mjs /runtime

# Export a relocatable Node runtime without shipping the toolchain or build credentials.
FROM scratch AS portable
COPY --from=builder /runtime/ /
COPY apps/web/public/downloads/ public/downloads/

FROM node:24-bookworm-slim AS production
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 EMIMAP_BIND=0.0.0.0
WORKDIR /app
COPY --from=builder --chown=node:node /runtime/ ./
# Installing a new verified client does not invalidate the web build.
COPY --chown=node:node apps/web/public/downloads/ public/downloads/
USER node
EXPOSE 3000
HEALTHCHECK --interval=20s --timeout=10s --start-period=30s --retries=3 \
  CMD ["node","-e","fetch('http://127.0.0.1:3000/api/health',{signal:AbortSignal.timeout(8000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "start.cjs"]
