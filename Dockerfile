# syntax=docker/dockerfile:1

# ---- Stage 1: build the React client ----
FROM node:20-bookworm-slim AS client-build
WORKDIR /build/client
COPY client/package*.json ./
RUN npm ci
# Copy sources explicitly (never the host's node_modules, which would clobber the Linux install)
COPY client/index.html client/vite.config.js client/tailwind.config.js client/postcss.config.js ./
COPY client/src ./src
RUN npm run build

# ---- Stage 2: install server deps (build tools only needed if no prebuilt sqlite binary) ----
FROM node:20-bookworm-slim AS server-deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /build/server
COPY server/package*.json ./
RUN npm ci --omit=dev

# ---- Stage 3: runtime ----
FROM node:20-bookworm-slim
ENV NODE_ENV=production \
    PORT=3001 \
    DB_FILE=/data/tracker.db
WORKDIR /app
COPY --from=server-deps /build/server/node_modules ./server/node_modules
COPY server/package.json server/index.js ./server/
COPY --from=client-build /build/client/dist ./client/dist
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME /data
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/jobs').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]
