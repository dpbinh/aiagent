---
name: homex-platform
description: >-
  HomeX platform architecture, Kong API Gateway routes, Kafka topology,
  RabbitMQ async tasks, Protobuf schemas, authentication (homex-security-service,
  JWT HS512, OpenAM, Keycloak), Azure DevOps CI/CD, and on-prem Kubernetes
  deployment (spiral-scheme/apps/homex.yaml, homex-devops). Activate when
  configuring routes, Kafka topics, RabbitMQ queues, Feign/Protobuf integrations,
  auth/security flows, or CI/CD and K8s deployments in HomeX.
---

# HomeX Platform & Topology

Platform-level reference for traffic routing, messaging, auth, integrations, and CI/CD across the HomeX monorepo.

## Golden Rules

1. **Single Source of Truth for Kong & Kafka**: `spiral-scheme/apps/homex.yaml` defines Kong routes/plugins, Kafka topics/ACLs, Keycloak clients, Vault modules, Ceph, and Sonar onboarding. **Edit routes/topics there — never in service repos.**
2. **Gateway Path ≠ Spring Context Path**: Mobile calls short Kong prefixes (e.g. `/pos-mngt/`, `/backend-som/`), which Kong strips and rewrites to `/<service>-service/...` (e.g. `/pos-mngt-service/`, `/som-contract/`).
3. **New Kafka Topics**: Must be added to **every** environment block in `homex.yaml` (nonprod suffixes `-DEV`/`-QC`/`-STAG` or lowercase `-dev`/`-qc`/`-stag` for `homex.*`; no suffix in prod). Prefix with `HOMEX.` or `homex.` so existing `localapp` roles cover them.
4. **Auth Flow**: Mobile → Kong (`middleman-validation-<env>`) → `homex-security-service` (`/security-service/api/authentication/authenticate`, JWT HS512 + OpenAM) → returns `auth_data` and `x-canary` headers upstream.
5. **CI/CD**: SonarQube gate runs on `develop` **only** (never expect Sonar on feature branches). `develop` deploys to DEV/QC; `release/*` and `hotfix/*` deploy to Staging/Prod.
6. **Shared Clients**: Always use `homex-async-task-client` (RabbitMQ), `homex-central-config-client` (runtime config), and `homex-hci-client` (Cabinet APIs) — never hand-roll raw HTTP/AMQP plumbing.

## Service Catalog Quick Reference

| Category | Modules |
|---|---|
| **Mobile & Web FE** | `homex-android` (Kotlin MVVM), `homex-ios` (Swift), `homex-admin-web`, `homex-appstore` |
| **Core BE (Java 21)** | `homex-security-service`, `homex-pos-mngt`, `homex-contract-mngt`, `homex-communication-mngt`, `homex-report`, `samobile-service`, `homex-lead-producer-service`, `homex-async-task-service`, `homex-central-config-service`, `homex-data-collector-service`, `homex-external-event-processor`, `homex-configuration-service` *(legacy)* |
| **Legacy BE (Java 11)** | `lds-saleapp`, `lds-allocation`, `lds-common` |
| **Shared Libs / Schemas** | `homex_service_fwk`, `homex-application-protobuf-common`, `homex-central-config-client`, `homex-hci-client`, `homex-async-task-client` |
| **Platform / Ops / Test** | `spiral-scheme`, `homex-devops`, `homex-*-job` / `homex-cronjob-*`, `homex-test-automation` |

## Reference Guides (Load on Demand)

| Topic | Reference File | When to Read |
|---|---|---|
| Kong Route Map, Ingresses, Keycloak & Kafka Topology | [references/gateway-kafka.md](references/gateway-kafka.md) | Checking mobile→service URL mapping, partner ingresses, Kafka topics/ACLs |
| Auth/Security, RabbitMQ, Feign, Protobuf & External Partners | [references/integrations-auth.md](references/integrations-auth.md) | Implementing auth, Protobuf events, async tasks, Feign clients, Android security |
| Azure DevOps CI/CD, Docker, K8s On-Prem, Vault & Environments | [references/infra-cicd.md](references/infra-cicd.md) | Debugging pipelines, env profiles, K8s manifests, Maven registry |
