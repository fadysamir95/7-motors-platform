# The website. NEXT_PUBLIC_* values are written into the pages at build time: rebuild after changing any of them.
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci -w apps/web --include-workspace-root
COPY apps/web apps/web
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SITE_URL
ARG API_INTERNAL_URL=http://api:3001
ARG NEXT_PUBLIC_CONTACT_PHONE
ARG NEXT_PUBLIC_CONTACT_WHATSAPP
ARG NEXT_PUBLIC_CONTACT_EMAIL
ARG NEXT_PUBLIC_CONTACT_ADDRESS
ARG NEXT_PUBLIC_SOCIAL_FACEBOOK
ARG NEXT_PUBLIC_SOCIAL_INSTAGRAM
ARG NEXT_PUBLIC_SOCIAL_TIKTOK
ARG NEXT_PUBLIC_RETURN_DAYS
ARG NEXT_PUBLIC_DELIVERY_DAYS
RUN npm run build -w apps/web && chown -R node:node apps/web/.next
WORKDIR /app/apps/web
ENV NODE_ENV=production API_INTERNAL_URL=http://api:3001
USER node
CMD ["npm", "run", "start"]
