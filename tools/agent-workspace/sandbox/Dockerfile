FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

# Rename default UID/GID 1000 'node' user to 'agent'
RUN groupmod -n agent node \
    && usermod -l agent -d /home/agent -m node \
    && mkdir -p /home/agent/.local/bin /home/agent/.gemini /workspaces /app/bridge \
    && chown -R agent:agent /home/agent /workspaces /app

WORKDIR /app/bridge
COPY --chown=agent:agent bridge/ /app/bridge/

ENV PATH="/home/agent/.local/bin:${PATH}"
ENV BRIDGE_PORT=7070
ENV WORKSPACE_ROOT=/workspaces
ENV AGENT_CLI_BIN=agy
ENV AGENT_CLI_ARGS="acp --stdio"

USER agent

# Install Antigravity CLI (agy) into /home/agent/.local/bin
RUN curl -fsSL https://antigravity.google/cli/install.sh | bash \
    && rm -rf /home/agent/.cache/antigravity \
    && agy --version

WORKDIR /workspaces

EXPOSE 7070

CMD ["node", "/app/bridge/server.mjs"]
