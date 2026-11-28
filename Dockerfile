FROM node:22-alpine

ARG VERSION=dev
ENV NODE_ENV=production \
    PORT=8484 \
    POCKETARR_VERSION=${VERSION}

WORKDIR /app
COPY package.json server.js ./
COPY public ./public

LABEL org.opencontainers.image.title="Pocketarr" \
      org.opencontainers.image.description="Mobile-first dashboard for Sonarr, Radarr, qBittorrent and Tautulli" \
      org.opencontainers.image.source="https://github.com/va3-tor-byt/pocketarr" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.licenses="MIT"

EXPOSE 8484
USER node
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health || exit 1
CMD ["node", "server.js"]
