# The API. Migrations run at every start (a no-op when the database is up to date).
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# Development dependencies are kept: the Prisma CLI (migrations), ts-node (seed, password reset) and @prisma/client live there.
RUN npm ci
COPY apps/api apps/api
# Read by the branded part image and the frame drawn on car photos.
COPY apps/web/public apps/web/public
RUN cd apps/api && npx prisma generate && npm run build && mkdir -p uploads && chown node:node uploads
WORKDIR /app/apps/api
ENV NODE_ENV=production
USER node
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/src/main"]
