# SPDX-License-Identifier: AGPL-3.0-only
# © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
#
# stdio-first container. The HTTP adapter is loopback-only by design; for a
# remote HTTP entry use docker-compose.http.yml, which runs the loopback daemon
# plus the bearer-token gateway. Do not publish 7788 directly.

FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    OMNI_HOME=/data

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY . .
RUN mkdir -p /data && chown -R node:node /data

USER node
VOLUME ["/data"]

ENTRYPOINT ["node", "hosts/mcp/bin.mjs"]
