# HomeX Integrations & Auth Security

## 1. Authentication & Security (`homex-security-service`)

- **Package**: `vn.homecredit.homex.security`
- **Mechanism**: JWT (JJWT, **HS512**) + **OpenAM** token validation (`validateOpenAMToken`).
- **Infra**: Redis (token/session cache), RabbitMQ (async security events).
- **Per-endpoint security properties**: Managed dynamically by `homex-configuration-service` (`RequestSecurityPropertyEntity`, `/api/request-security-properties`) without redeployment.
- **Android Security (`homex-android`)**:
  - `BaseSecureActivity` enforces `FLAG_SECURE` + portrait orientation.
  - DexGuard enabled on `qcRelease` and `productionRelease`.
  - Chucker HTTP inspector on `dev`/`qc`; no-op on `staging`/`production`.
  - `EncryptedSharedPreferences` for sensitive local storage.

## 2. Protobuf Schemas (`homex-application-protobuf-common`)

Location: `homex-application-protobuf-common/src/main/proto/`. Run `mvn generate-sources` before building; **never edit generated sources**.

| Schema | Purpose |
|---|---|
| `ApplicationDTO.proto` | Loan application data |
| `ClientProfileDataDTO.proto` | Customer profile |
| `ContractDTO.proto` | Contract data |
| `ScoringDTO.proto` | Credit scoring result |
| `EKYCData` / `OCRIdCard.proto` | eKYC identity documents |
| `DocumentDTO.proto` / `FileTransferDTO.proto` | Document handling |
| `UserEventOutboxMessageProto.proto` / `OutboxMessageProto.proto` | Outbox pattern events |
| `OfferCalculateProto.proto` | Offer calculation |
| `QRCodeDTO.proto` / `DeviceDTO.proto` | QR payload / device registration |

## 3. RabbitMQ — Async Task Service (`homex-async-task-service`)

Use `homex-async-task-client` SDK from other services to publish tasks.

| Queue | Exchange | Type | Purpose |
|---|---|---|---|
| `async-task.task-register.queue` | `async-task.task-register.exchange` | FanoutExchange | Register new async task |
| `async-task.task-status-update.queue` | `async-task.task-status-update.exchange` | HeadersExchange | Update task status |
| `async-task.schedule-register.queue` | `async-task.schedule-register.exchange` | FanoutExchange | Register scheduled task |
| — | `async-task.schedule-event.exchange` | — | Fire scheduled events |

Perf script: `scripts/perf_test_schedule_register.py` (`pika`).

## 4. Shared Clients & External Partners

- **Feign (`homex_service_fwk`)**: Live in `client/XxxFeignClient.java`; annotate main app with `@EnableHXFeignInterceptor` for auth header & trace ID propagation.
- **Central Config**: `homex-central-config-service` (custom API, NOT Spring Cloud Config) + `homex-central-config-client` auto-configure starter.
- **HCI / Cabinet**: `homex-hci-client` wraps `net.homecredit.cabinet:*` — never make raw HTTP calls to Cabinet APIs.
- **Firebase (Mobile)**: FCM push, Analytics, Crashlytics (`google-services.json` is not committed).
- **External Partners**: OpenAM (auth), Azure DevOps Artifacts (Maven registry), Microsoft Power Automate (Alertmanager webhook), Cao Phong dealer (`/cao-phong/v1/api/order`).
