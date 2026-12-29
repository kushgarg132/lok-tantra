# LokTantra API (Fastify). Build from the repo root so the npm workspaces resolve:
#   docker build -f backend/Dockerfile -t loktantra-api .
FROM node:20-alpine
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app

# Manifests first, for layer caching. frontend/package.json is only there so the
# workspace lockfile resolves; its dependencies are not installed.
COPY package.json package-lock.json tsconfig.base.json ./
COPY backend/package.json  backend/
COPY shared/package.json   shared/
COPY frontend/package.json frontend/
RUN npm ci -w backend -w shared --include-workspace-root

COPY shared  ./shared
COPY backend ./backend
RUN npx prisma generate --schema backend/prisma/schema.prisma

ENV NODE_ENV=production PORT=4000
# tsx reads backend/tsconfig.json from the working directory for the @/ aliases.
WORKDIR /app/backend
# A new volume takes its owner from here, so the node user can write to it (imports: Story 8.8; media: photos).
RUN mkdir -p /data/imports /data/media && chown node:node /data/imports /data/media
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-4000}/api/health" || exit 1
# tsx directly, not npx, so SIGTERM from docker stop reaches the server.
CMD ["/app/node_modules/.bin/tsx", "src/server.ts"]
