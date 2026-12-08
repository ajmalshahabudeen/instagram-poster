FROM node:24-bookworm-slim AS deps
RUN apt-get update && apt-get install -y --no-install-recommends openssl python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=oven/bun:1.3.14 /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile && npm rebuild better-sqlite3
FROM deps AS build
COPY next.config.ts postcss.config.mjs tsconfig.json prisma.config.ts ./
COPY prisma ./prisma
COPY app ./app
COPY components ./components
COPY hooks ./hooks
COPY lib ./lib
COPY public ./public
ENV NEXT_TELEMETRY_DISABLED=1 DATABASE_URL=file:/data/poster.db
RUN node node_modules/prisma/build/index.js generate && bun run build

FROM node:24-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/migrate
RUN npm install --no-audit --no-fund --omit=dev prisma@7.10.1 && npm cache clean --force
COPY prisma ./prisma
COPY prisma.config.ts .
WORKDIR /app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 DATABASE_URL=file:/data/poster.db HOSTNAME=0.0.0.0 PORT=3000
CMD ["sh","-c","cd /opt/migrate && node node_modules/prisma/build/index.js migrate deploy && cd /app && exec node server.js"]
