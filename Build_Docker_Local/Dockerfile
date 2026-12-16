ARG HOMEFINANCE_BASE_IMAGE=homefinance-local-base:local
FROM ${HOMEFINANCE_BASE_IMAGE} AS frontend-build
WORKDIR /opt/homefinance/frontend
COPY frontend/package*.json ./
RUN --mount=type=bind,from=npm_cache,target=/tmp/npm-cache/_cacache,rw \
    npm ci --offline --include=dev --no-audit --no-fund --cache /tmp/npm-cache
COPY frontend/ ./
RUN npm run build

FROM ${HOMEFINANCE_BASE_IMAGE}
ARG APP_VERSION
WORKDIR /opt/homefinance/backend

ENV NODE_ENV=production
ENV PORT=3000
LABEL org.opencontainers.image.title="HomeFinance" \
      org.opencontainers.image.version="${APP_VERSION}"

COPY backend/package*.json ./
RUN --mount=type=bind,from=npm_cache,target=/tmp/npm-cache/_cacache,rw \
    npm_config_nodedir=/usr/local npm ci --offline --omit=dev --no-audit --no-fund --cache /tmp/npm-cache \
    && node -e 'require("argon2")'
COPY backend/ ./
COPY --from=frontend-build /opt/homefinance/frontend/dist /opt/homefinance/frontend/dist

EXPOSE 3000

CMD ["node", "server.js"]
