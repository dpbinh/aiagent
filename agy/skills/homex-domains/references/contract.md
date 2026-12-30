# Domain: Contract Management & SA Mobile

Spans **`homex-contract-mngt`** and **`samobile-service`** (both Java 21, Spring Boot 3.x).

## 1. `homex-contract-mngt`
- **Package**: `vn.homecredit.homex.contract` | **Kong**: `/contract-mngt/` → `/contract-mngt-service/`
- **Controllers (`controller/`)**:
  - `ContractV2Controller`: `GET /api/contract/v2`, `GET /api/contract/v2/{id}`
  - `TicketController`: `POST /api/ticket`, `GET/PUT* /api/ticket/{id}` (cancellation/correction tickets; validate `TicketProcessType.fromId(...)` before DB write → notify via Kafka)
  - `CustomerContractHistoryController`: `GET /api/customer-contract-history`
  - `InternalContractController` (`controller/internal/`): `GET/POST /internal/api/contract` (service token)
  - `PosControllerV2`: `GET /v2/api/pos`
- **Key Domain Types (`domain/`)**: `ContractProjection`, `TicketProcessType` (enum).

## 2. `samobile-service`
- **Package**: `vn.homecredit.saonmobile` | **Kong**: `/backend-som/` → `/som-contract/`
- **Controllers (`endpoint/rest/`)**:
  - `ApplicationV5Controller`: `POST /api/application`, `GET /api/application/{id}`
  - `ContractV3Controller`: `GET /api/contract/v2/{id}`, `GET /api/contract/v3/{id}`
  - `EKYCController`: `POST /api/ekyc`
  - `OfferController` / `CustomerOfferV3Controller` / `CampaignV2Controller`: `GET /api/offer`, `POST /api/offer/calculate`, `GET /api/customer-offer/v2`, `GET /api/customer-offer/v3`, `GET /api/campaign/v2`
  - `LoanController`: `GET /api/loan/{id}`
- **Entities (`domain/`)**: `EKYCData`, `ScoringResult`, `ApplicationTracking`.
- **Protobuf (`homex-application-protobuf-common`)**: `ApplicationDTO.proto`, `ContractDTO.proto`, `ScoringDTO.proto`, `OfferCalculateProto.proto`, `EKYCData`.
- **Lifecycle**: `POST /api/application` → Score → `POST /api/ekyc` → `POST /api/offer/calculate` → `GET /api/contract/v3` → OTP (`homex-communication-mngt`) → Signed.

## Android (`homex-android`)
- Cancellation: `vn.hcvn.lm.homex.contractCancellation`
- Signing & PDF: `vn.hcvn.lm.som.ui.contract`, `som.ui.signed`, `som.ui`

*\*Existing `PUT` endpoints are legacy — use `POST` for new update endpoints.*
