# HomeX Kong API Gateway & Kafka Topology

Derived from `spiral-scheme/apps/homex.yaml`.

## 1. End-to-End Request Flow

1. Mobile (`BuildConfigHolder.kt` / `Environment.swift`) calls `https://homex[-dev|-qc|-stag].homecredit.vn/`.
2. Kong runs `middleman-validation-<env>`: forwards `client-id`, `client-secret`, `CurrentAppVersion`, `Platform`, `Authorization` to `homex-security-service` (`/security-service/api/authentication/authenticate`). Response headers `auth_data` and `x-canary` propagate upstream.
3. Kong strips the gateway path (`konghq.com/strip-path: "true"`), prepends `konghq.com/path` rewrite, and proxies to the k8s service on port `8080`.
4. Prod ingresses (`homex`, `alpha`, `hcnet`) set 180s connect/read/send timeouts.

## 2. Kong Route Map (Prod Ingress `homex`)

| Mobile Path | Upstream K8s Service (:8080) | Rewritten Context Path | Auth Plugin |
|---|---|---|---|
| `/security/api/authentication/{login,otp/verify,otp/resend}` | `homex-security-service` | `/security-service/api/authentication/...` | middleman |
| `/security` | `homex-security-service` | `/security-service` | middleman |
| `/async-task` | `homex-async-task` | *(none)* | middleman |
| `/backend-som/` | `homex-samobile-service` | `/som-contract/` | middleman |
| `/contract-mngt/` | `homex-contract-mngt` | `/contract-mngt-service/` | middleman |
| `/communication-mngt-service/` | `homex-communication-mngt` | `/communication-mngt-service/` | middleman |
| `/pos-mngt/` | `homex-pos-mngt` | `/pos-mngt-service/` | middleman |
| `/allocation-service/` | `homex-lds-allocation` | `/allocation-service/` | middleman |
| `/salesapp/` | `homex-lds-saleapp` | `/saleapp-service/` | middleman |
| `/report/` | `homex-report` | `/report-service/` | middleman |
| `/backend-configuration/` | `homex-central-config-service` | `/configuration-service/` | middleman |
| `/dcs/` | `homex-data-collector-service` | `/data-collector-service/` | middleman |
| `/tintin-static/` | `cas-nginx-static` (`prod-green-cas`) | `/tintin-static/` | `storagetoken-auth-prod` |
| `/ext/dealer/cao-phong` | `homex-samobile-service` | `/som-contract/cao-phong` | `keycloak-validation-homex` + `rate-limiting` |

*No mobile route*: `homex-lead-producer-service`, cron jobs, `homex-configuration-service`.

## 3. Partner (`homex-hcnet`) & Other Ingresses

| Ingress | Path | Upstream | Plugins |
|---|---|---|---|
| `homex-hcnet` | `/external/api/offer-letter` | `homex-external-event-processor-service` → `/external-event-processor-service/api/offer-letter` | `key-auth` (`apikey`), `acl-homex-prod`, `rate-limiting` (150/s) |
| `homex-hcnet` | `/organization/v1/api/notification/issue/comment` | `homex-lds-saleapp` → `/saleapp-service/...` | `basic-auth-apigw`, `acl-homex-prod`, `rate-limiting` |
| `appstore` | `/` | `homex-appstore:3000` | `prometheus-ext` |

Consumers: `notihub` (key-auth), `jirasd` (basic-auth); credentials in Vault (`kong-shared/consumers/...`).

## 4. Ingresses per Environment & Keycloak

- **Prod PDC** (`apps-country-k8s-pdc-prod-green`): `homex` + `alpha` (canary namespaces `prod-green-alpha-homex`), `deny-client-ip`.
- **Prod DRC** (`apps-country-k8s-drc-prod-green`): `homex` only (no alpha).
- **Nonprod** (`apps-country-k8s-pdc-nonprod-green`): Gateway API `httproutes` (`homex-{dev,qc,stag}` + `*-alpha`), `pre-function-block-sensitive-paths`.
- **Keycloak (partner realm)**: `homex-{dev,qc,stag}` (2h token) on `keycloak-auth-uat`; `homex` (5m token, 30m idle/max) on `keycloak-auth`, issuer `https://auth.homecredit.vn/realms/partner`.

## 5. Kafka Topology

Clusters: `kafka-nonprod.hcnet.vn`, `kafka-prod.hcnet.vn`, `kafka-prodsec.hcnet.vn` (audit logs). Defaults: 3 partitions, 7d retention. Nonprod appends `-DEV|-QC|-STAG` (or lowercase `-dev|-qc|-stag` for `homex.*`).

| Domain | Prod Topic Names | Direction |
|---|---|---|
| **Lead events** | `homex.lds.lead-event.v1` (+ `.recovery.v1`), `LDS_STANDARDIZED_LEAD_PROD`, `HOMEX-RTDM-LEAD-INFOS`, `HOMEX-MSIG-LEAD-INFOS`, `SOB-LEAD-OFFER-PROD` | lead services ↔ SOB/RTDM/MSIG |
| **User events** | `homex.user.authentication-event.v1`, `homex.user.activity-event.v1` (+ `.recovery.v1`) | security/saleapp → analytics |
| **Sales perf** | `HOMEX_TO_CAS_SALE_PERFORMANCE_PROD`, `HOMEX-TO-CAS.SOM.PERFORMANCE.PROD`, `HOMEX_TO_BCS_SALE_PERFORMANCE_PROD` | HomeX → CAS/BCS |
| **POS / check-in** | `HOMEX_TO_CAS_CHECKIN_PROD`, `HOMEX_TO_CAS_CHECKIN_VISIT_POS_PROD`, `HOMEX_TO_CAS_UPDATE_POS_PROD` | HomeX → CAS |
| **CAS → HomeX** | `CAS_TO_HOMEX_RESOURCE_ALLOCATION`, `CAS_TO_HOMEX_SHIFT_PLANNING_PROD`, `CAS_TO_HOMEX_VISIT_POS_PROD` | CAS → HomeX (`localapp` RW) |
| **eKYC / ID** | `HOMEX.SOM.PROD.TRUEID_EKYC_RESULT`, `HOMEX.SOM.PROD.INVX_EKYC_RESULT`, `HOMEX.EKYP.DOCUMENT_UPDATE_NOTIFY`, `homex.id-card-nfc.v1`, `HOMEX.GMA.SA_VERIFICATION.RESULT.V1` | samobile ↔ EKYP/GMA |
| **Logging / Audit** | `COE-LOG-HOMEX`; `HOMEX.HOMEX.{SECURITY,SALEAPP,SAMOBILE}.PROD.AUDIT-LOGS` (5d retention, `prodsec`) | services → COE / `homex-sec-user` |

ACLs: Kafka user `localapp` has RW on `HOMEX.`/`homex.` and RO on `CAS.`, `VAS.`, `GMA.`, `COE.`, `LION.`. External consumers allowed: `LION, BNPL, GMA, HOMBO, SVAS, ESIG, EPOS2, PAC, ACLW, SOB` (+ `EKYP` in nonprod).
