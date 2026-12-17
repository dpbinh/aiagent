# Stage 1: Build Spring Boot jar
FROM maven:3.9-eclipse-temurin-21 AS builder
WORKDIR /app

COPY pom.xml .
RUN mvn dependency:go-offline -B

COPY src ./src
RUN mvn package -DskipTests -B

# Stage 2: Runtime image with Java 21 JRE and git (required for worktree management)
FROM eclipse-temurin:21-jre
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends git curl \
    && rm -rf /var/lib/apt/lists/* \
    && if ! getent group 1000 >/dev/null; then groupadd -g 1000 agent; else groupmod -n agent "$(getent group 1000 | cut -d: -f1)"; fi \
    && if ! id -u 1000 >/dev/null 2>&1; then useradd -m -u 1000 -g 1000 -s /bin/bash agent; else usermod -l agent -d /home/agent -m "$(getent passwd 1000 | cut -d: -f1)"; fi \
    && mkdir -p /workspaces /app \
    && chown -R 1000:1000 /workspaces /app

COPY --chown=1000:1000 --from=builder /app/target/*.jar app.jar

USER 1000:1000

EXPOSE 8080

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
