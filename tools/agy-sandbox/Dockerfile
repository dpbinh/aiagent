FROM eclipse-temurin:21-jdk

ARG MAVEN_VERSION=3.9.9
ENV DEBIAN_FRONTEND=noninteractive \
    MAVEN_HOME=/opt/maven

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        python3 python3-pip python3-venv git curl ca-certificates ripgrep jq \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

# Maven
RUN mkdir -p /opt/maven \
    && curl -fsSL https://archive.apache.org/dist/maven/maven-3/${MAVEN_VERSION}/binaries/apache-maven-${MAVEN_VERSION}-bin.tar.gz \
       | tar -xz --no-same-owner --strip-components=1 -C /opt/maven \
    && ln -s /opt/maven/bin/mvn /usr/local/bin/mvn

RUN useradd --create-home --uid 10001 --shell /bin/bash dev \
    && mkdir -p /home/dev/.gemini /home/dev/.m2 \
    && chown -R dev:dev /home/dev

USER dev
ENV HOME=/home/dev \
    PATH=/home/dev/.local/bin:$PATH

# Antigravity CLI (installs to ~/.local/bin/agy)
RUN curl -fsSL https://antigravity.google/cli/install.sh | bash \
    && agy --version \
    && printf "alias agy-y='agy --dangerously-skip-permissions'\n" >> /home/dev/.bash_aliases

WORKDIR /workspace

COPY --chown=dev:dev entrypoint.py /home/dev/entrypoint.py
ENTRYPOINT ["python3", "/home/dev/entrypoint.py"]
CMD ["agy", "--dangerously-skip-permissions"]
