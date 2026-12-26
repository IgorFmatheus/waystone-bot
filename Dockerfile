# syntax=docker/dockerfile:1

# A versão da imagem precisa ser igual à do pacote playwright no package.json.
ARG PLAYWRIGHT_VERSION=1.66.1

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && pnpm prune --prod --ignore-scripts

FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=pwuser:pwuser /app/package.json ./
COPY --from=build --chown=pwuser:pwuser /app/node_modules ./node_modules
COPY --from=build --chown=pwuser:pwuser /app/dist ./dist
COPY --from=build --chown=pwuser:pwuser /app/drizzle ./drizzle
COPY --from=build --chown=pwuser:pwuser /app/assets ./assets
RUN mkdir -p /app/data && chown pwuser:pwuser /app/data
USER pwuser
CMD ["node", "dist/main.js"]
