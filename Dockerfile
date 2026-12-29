# One image for the web app, the worker and the database migration (see docker-compose.yml)
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx next build

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/.next ./.next
COPY public ./public
COPY lib ./lib
COPY worker ./worker
COPY scripts ./scripts
COPY db ./db
COPY next.config.ts tsconfig.json ./
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["npx", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
