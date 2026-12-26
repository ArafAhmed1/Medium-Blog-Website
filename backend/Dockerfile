# syntax=docker/dockerfile:1.7
# ---------- Base ----------
FROM node:22-alpine AS base
RUN apk add --no-cache openssl
WORKDIR /app

# ---------- Dependencies (cached on lockfile changes) ----------
FROM base AS deps
COPY package.json package-lock.json ./
COPY common/package.json ./common/
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
RUN npm ci

# ---------- Build ----------
FROM deps AS build
COPY common ./common
COPY backend ./backend
RUN npm run build -w common \
 && npx prisma generate --schema backend/prisma/schema.prisma \
 && npm run build -w backend

# ---------- Runtime ----------
# One image serves both the API (`node backend/dist/index.js`) and the
# background worker (`node backend/dist/worker.js`); docker-compose runs the
# same build with a different command.
FROM base AS runtime
ENV NODE_ENV=production
RUN apk add --no-cache tini
COPY --from=build /app /app
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
EXPOSE 8787
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "backend/dist/index.js"]
