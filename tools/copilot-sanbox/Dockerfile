FROM eclipse-temurin:21-jdk

ARG MAVEN_VERSION=3.9.9
ENV DEBIAN_FRONTEND=noninteractive \
    MAVEN_HOME=/opt/maven

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        python3 python3-pip python3-venv git curl ca-certificates ripgrep jq \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && npm install -g @github/copilot \
    && rm -rf /var/lib/apt/lists/*

# Maven
RUN mkdir -p /opt/maven \
    && curl -fsSL https://archive.apache.org/dist/maven/maven-3/${MAVEN_VERSION}/binaries/apache-maven-${MAVEN_VERSION}-bin.tar.gz \
       | tar -xz --no-same-owner --strip-components=1 -C /opt/maven \
    && ln -s /opt/maven/bin/mvn /usr/local/bin/mvn

# Java language server (lsp-config.json uses the `jdtls` command)
RUN mkdir -p /opt/jdtls \
    && curl -fsSL https://download.eclipse.org/jdtls/snapshots/jdt-language-server-latest.tar.gz \
       | tar -xz --no-same-owner -C /opt/jdtls \
    && ln -s /opt/jdtls/bin/jdtls /usr/local/bin/jdtls

COPY entrypoint.py /usr/local/bin/entrypoint.py

RUN useradd --create-home --uid 10001 --shell /bin/bash dev \
    && mkdir -p /home/dev/.copilot /home/dev/.m2 \
    && echo "alias copilot-n='copilot --no-mouse'" >> /home/dev/.bashrc \
    && chown -R dev:dev /home/dev

USER dev
ENV HOME=/home/dev
WORKDIR /workspace

ENTRYPOINT ["python3", "/usr/local/bin/entrypoint.py"]
CMD ["copilot"]
