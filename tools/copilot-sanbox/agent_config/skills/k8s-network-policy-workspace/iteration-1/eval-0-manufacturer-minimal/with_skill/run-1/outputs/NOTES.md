# homex-manufacturer-sync-job — egress policy summary

**Project:** homex-manufacturer-sync-job
**Namespace:** nprod-green-dev-homex
**File:** homex-manufacturer-sync-job.yml (CiliumNetworkPolicy, egress-only)

## Hosts / ports allowed

| Host | Port | Protocol | Source in config | Notes |
|------|------|----------|-------------------|-------|
| prc.vn00c1.vn.infra | 443 | TCP (HTTPS/TLS) | `hci.prc.host: https://prc.vn00c1.vn.infra` (application-dev.yml) | PRC OpenAPI (`/openapi/v1/manufacturers/active`); emitted with `serverNames` for SNI |
| dbhxvn_dev.hcnet.vn | 1521 | TCP | `spring.datasource.url: jdbc:oracle:thin:@//dbhxvn_dev.hcnet.vn:1521/...` (application-dev.yml) | Oracle database |

## Summary
2 external targets: 1 HTTPS host (prc.vn00c1.vn.infra:443) + Oracle DB (dbhxvn_dev.hcnet.vn:1521).

## Not included / caveats
- `VAR_DB_PASSWORD` and `VAR_HCI_PASSWORD` are env vars (secrets), not hosts — nothing to allow.
- No outbound proxy, Kafka, or partner FQDNs declared in config.
- Internal/in-cluster traffic, DNS, and default-deny/ingress are handled by cluster-wide default policies (not in this file).
