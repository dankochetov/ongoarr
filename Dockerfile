FROM oven/bun:1.4.3-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY vite.config.ts ./
COPY src ./src
# The built page holds the web part, so the sources that the runtime stage copies do not need it.
RUN bun run build && rm -r src/web

FROM oven/bun:1.4.3-alpine
WORKDIR /app
COPY package.json bun.lock ./
# Drizzle names the Bun types as an optional peer. Without the omit flag the type packages are installed too.
RUN bun install --frozen-lockfile --production --omit=peer
COPY --from=build /app/src ./src
COPY drizzle ./drizzle
COPY LICENSE THIRD_PARTY_NOTICES.md ./
COPY licenses ./licenses
COPY --from=build /app/dist ./dist
RUN mkdir /data && chown nobody /data
USER nobody
EXPOSE 8080
# Busybox wget exits with an error for a status of 400 or more. Inside the container the Host header is 127.0.0.1, which /health accepts.
HEALTHCHECK --interval=60s --timeout=3s --retries=3 --start-period=30s --start-interval=2s \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-8080}/health"
CMD ["bun", "src/server/main.ts"]
