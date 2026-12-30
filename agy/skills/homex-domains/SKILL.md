---
name: homex-domains
description: >-
  HomeX business domain map covering POS & Salesroom, Lead Management,
  Contract Management & SA Mobile, Communication (Notifications/OTP/Campaigns),
  and Reporting (KPI/Mistakes/Sales Performance). Activate when planning
  features, tracing cross-service flows, or locating controllers, entities,
  cron jobs, and Android packages in the HomeX monorepo.
---

# HomeX Business Domain Map

Quick index of the 5 core business domains in HomeX. Load the relevant domain reference file before exploring code or designing cross-service features.

## Domain-to-Service Matrix

| Domain | Backend Service(s) | Package Root | Base API Paths | Android Package | Reference |
|---|---|---|---|---|---|
| **POS & Salesroom** | `homex-pos-mngt` | `vn.homecredit.homex.pos` | `/api/pos`, `/v2/api/visiting-plan`, `/v2/api/shift-planning`, `/api/pos/survey` | `vn.hcvn.lm.homex.salesroom`, `module.newHome` | [references/pos-salesroom.md](references/pos-salesroom.md) |
| **Lead Management** | `homex-lead-producer-service` | `vn.homecredit.homex.leadproducer` | `/api/adhoc`, `/cao-phong/v1/api/order` | `vn.hcvn.lm.module` (lead sub-modules) | [references/lead-management.md](references/lead-management.md) |
| **Contract & Application** | `homex-contract-mngt`, `samobile-service` | `vn.homecredit.homex.contract`, `vn.homecredit.saonmobile` | `/api/contract/v2`, `/api/ticket`, `/internal/api/contract`, `/api/application`, `/api/ekyc`, `/api/offer`, `/api/loan` | `homex.contractCancellation`, `som.ui.contract`, `som.ui.signed` | [references/contract.md](references/contract.md) |
| **Communication** | `homex-communication-mngt` | `vn.homecredit.homex.communication` | `/api/notification`, `/v2/api/notification`, `/api/otp`, `/api/campaign`, `/api/internal-communication` | `LmApplication.kt` (FCM) | [references/communication.md](references/communication.md) |
| **Reporting & Analytics** | `homex-report` + 2 cron jobs | `vn.homecredit.homex.report` | `/api/report`, `/api/report/v2`, `/api/assignment`, `/api/mistake-report/v2`, `/api/sales-performance`, `/api/ui` | `viewmodel.mistakeCorrection` | [references/reporting.md](references/reporting.md) |

## Cross-Domain Flow Summary

```
Lead Ingestion (homex-lead-producer-service)
  ──Kafka──▶ Scoring & Application (samobile-service)
               ├── eKYC + Offer + Loan + Contract v3
               ├── OTP & Push Notifications (homex-communication-mngt)
               └── Contract Search / Cancellation Tickets (homex-contract-mngt)
POS / Shift / Visiting Plans (homex-pos-mngt)
  ──Kafka──▶ KPI, Sales Performance & Mistake Reports (homex-report)
```

*(Remember: existing `PUT` endpoints listed in domain references are legacy — all **new** update/state-change endpoints must use `POST` per `homex-backend`.)*
