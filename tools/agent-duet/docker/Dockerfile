# ---- builder ----
FROM node:22-bookworm-slim AS builder
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN chown node:node /src
USER node
COPY --chown=node:node package.json package-lock.json tsconfig.base.json ./
COPY --chown=node:node shared/package.json shared/
COPY --chown=node:node server/package.json server/
COPY --chown=node:node web/package.json web/
RUN npm ci --ignore-scripts=false && npm rebuild node-pty --foreground-scripts
COPY --chown=node:node . .
RUN npm run build && npm prune --omit=dev

# ---- runtime ----
FROM node:22-bookworm-slim
ARG EXTRA_APT_PACKAGES=""
RUN apt-get update && apt-get install -y --no-install-recommends \
      tmux git curl ca-certificates openssh-client python3 python3-pip python3-venv \
      build-essential procps less vim-tiny locales jq ripgrep $EXTRA_APT_PACKAGES \
 && sed -i 's/# en_US.UTF-8/en_US.UTF-8/' /etc/locale.gen && locale-gen \
 && rm -rf /var/lib/apt/lists/*
RUN groupmod -n agent node && usermod -l agent -d /home/agent -m node \
 && mkdir -p /workspace /app && chown -R agent:agent /workspace /app /home/agent
COPY docker/tmux.conf /etc/tmux.conf
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/entrypoint.sh
COPY --from=builder --chown=agent:agent /src/node_modules /app/node_modules
COPY --from=builder --chown=agent:agent /src/server/dist /app/server/dist
COPY --from=builder --chown=agent:agent /src/server/package.json /app/server/
COPY --from=builder --chown=agent:agent /src/web/dist /app/web/dist
RUN rm -rf /app/node_modules/@agy-web \
 && find /app/node_modules/node-pty -name spawn-helper -exec chmod 755 {} \;
ENV NODE_ENV=production \
    LANG=en_US.UTF-8 \
    PATH=/home/agent/.local/bin:$PATH \
    WORKSPACE_ROOT=/workspace \
    TMUX_CONF=/etc/tmux.conf \
    WEB_DIST=/app/web/dist \
    PORT=3000 \
    HOME=/home/agent
USER agent
WORKDIR /workspace
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD curl -fsS http://localhost:3000/api/health || exit 1
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "/app/server/dist/index.js"]
