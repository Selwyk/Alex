# Servidor de Alex: un único contenedor, sin dependencias externas (SQLite integrado en Node).
FROM node:24-alpine

RUN apk add --no-cache openssl tini su-exec \
 && mkdir -p /data && chown node:node /data

WORKDIR /app
COPY package.json ./
COPY src ./src
COPY docker-entrypoint.sh /usr/local/bin/

ENV NODE_ENV=production \
    ALEX_DATA_DIR=/data \
    ALEX_PORT=8443 \
    NODE_NO_WARNINGS=1

VOLUME ["/data"]
EXPOSE 8443

HEALTHCHECK --interval=60s --timeout=5s CMD wget -q --no-check-certificate -O /dev/null https://127.0.0.1:8443/api/health || exit 1

ENTRYPOINT ["/sbin/tini", "--", "docker-entrypoint.sh"]
CMD ["node", "src/server.js"]
