# HomeX Infrastructure, CI/CD & Environments

## 1. Azure DevOps CI/CD

Each `homex-*` service has an `azure-pipelines.yml` at its root.

| Branch | SonarQube | Maven Build + Test | Docker Build/Push | K8s Deploy Target |
|---|---|---|---|---|
| `develop` | ✅ | ✅ | ✅ | DEV + QC |
| `release/*` | ❌ | ✅ | ✅ | Staging / Production |
| `hotfix/*` | ❌ | ✅ | ✅ | Staging / Production |
| Feature branches | ❌ | ❌ | ❌ | None |

> SonarQube (`sonar.homecredit.vn`) runs **only on `develop`** (13 service repos onboarded; cron jobs are not onboarded).

## 2. Docker & Kubernetes (On-Prem)

- **Docker**: Multi-stage `Dockerfile` per service (Maven compile → JRE runtime).
- **K8s Manifests**: Centrally managed in `homex-devops/deployment-onprem/` (`prod-green/<service-name>/`, `homex-rabbitmq-helm/`, `service-monitoring/`).
- **Alerting**: Prometheus Alertmanager → Microsoft Power Automate webhook.

## 3. Environments, Vault & Storage

- **Spring profiles**: `local`, `dev`, `qc`, `staging`, `production`.
- **Android flavors**: `dev`, `qc` (Chucker ON), `staging`, `production` (DexGuard ON) × `debug`/`release`.
- **Vault**: One `app_modules` entry per service/job + `redis-cluster`, `rabbitmq-cluster`. Access groups: `VN.K8S.HOMEX.RO` / `VN.K8S.HOMEX.RW`.
- **Ceph buckets (nonprod)**: `nprod-homex-{dev,qc,stag}` (10 GB each).
- **Postgres (dev)**: `postgres-dev.hcnet.vn`, DB/schema `homex_dev`.
- **Maven Package Registry**: Azure DevOps Artifacts (`https://pkgs.dev.azure.com/hc-vn/HomeX/_packaging/...`). Strip username prefixes from remote URLs (`https://user@dev.azure.com/...` → `https://dev.azure.com/...`).

## 4. Utility Tools

- `scripts/perf_test_schedule_register.py` — RabbitMQ async-task perf test
- `rsa_signer_app/` & `homex-generate-signature/` — RSA signature utilities
