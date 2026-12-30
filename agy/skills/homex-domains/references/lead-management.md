# Domain: Lead Management (`homex-lead-producer-service`)

- **Service**: `homex-lead-producer-service` (Java 21, Spring Boot 3.x) | **Package**: `vn.homecredit.homex.leadproducer`
- **Kong**: No mobile route; partner dealer route `/ext/dealer/cao-phong` → `samobile-service` (Keycloak auth).
- **Scope**: Lead ingestion from external sources, scoring event publishing, dealer order intake.

## Key Controllers & Endpoints (`endpoint/rest/`)

- `AdhocController`: `POST /api/adhoc` (internal manual triggers), `GET /api/test` (dev health)
- `CPDealerOrderController` (`endpoint/rest/external/`): `POST /cao-phong/v1/api/order` (partner token — Cao Phong dealer orders)

## Flow & Key Entities (`entity/`)

```
POST /cao-phong/v1/api/order → validate → save ReceivedLeadHistory → publish Kafka event (ScoringDTO Protobuf) → downstream scoring & assignment
```

- `Lead` (`entity/Lead.java`): Core lead record
- `ReceivedLeadHistory` (`entity/ReceivedLeadHistory.java`): Ingestion audit log
- Protobuf: `ScoringDTO.proto` (`homex-application-protobuf-common`)

## Android (`homex-android`)

`vn.hcvn.lm.module` (lead sub-modules).
