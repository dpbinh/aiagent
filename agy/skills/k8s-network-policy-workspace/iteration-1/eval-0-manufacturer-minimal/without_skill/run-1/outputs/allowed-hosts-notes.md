# homex-manufacturer-sync-job — Egress policy notes

Source config:
- src/main/resources/config/application.yml
- src/main/resources/config/application-dev.yml

## Allowed egress (besides DNS to kube-dns:53)

| Purpose             | Host                   | Port | Protocol | Source config key        |
|---------------------|------------------------|------|----------|--------------------------|
| Oracle database     | dbhxvn_dev.hcnet.vn    | 1521 | TCP      | spring.datasource.url    |
| HCI PRC OpenAPI     | prc.vn00c1.vn.infra    | 443  | TCP (HTTPS) | hci.prc.host          |

Notes:
- DB URL: jdbc:oracle:thin:@//dbhxvn_dev.hcnet.vn:1521/hxvn_app_default.hcnet.vn
- PRC host: https://prc.vn00c1.vn.infra (no explicit port -> HTTPS 443)
- DNS egress to kube-system/kube-dns on 53 UDP/TCP is required for Cilium toFQDNs enforcement.
