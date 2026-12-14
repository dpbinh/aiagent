# homex-contract-mngt — egress allow-list

Namespace: `nprod-green-dev-homex`
Source config: `application.yml` (keys) + `application-dev.yml` (dev values)

## External hosts allowed (outside the cluster)

| Host | Port | Proto | Purpose |
|------|------|-------|---------|
| dbhxvn_dev.hcnet.vn | 1521 | TCP | Oracle DB (`spring.datasource.url`) |
| sso.vn00c1.vn.infra | 443 | TCP/HTTPS | HCI SSO / DMS OAuth token (`dms.access-token-uri`, `homex.hci.ssov2.accessTokenUri`) |
| api.dms.vn00c1.vn.infra | 443 | TCP/HTTPS | DMS document API (`dms.host`) |
| cas-dev.homecredit.vn | 443 | TCP/HTTPS | CAS external API (`cas.domain`) |
| pif.vn00c1.vn.infra | 443 | TCP/HTTPS | HCI PIF (`homex.hci.pif.host`) |
| homesis.vn00c1.vn.infra | 443 | TCP/HTTPS | HCI HomeSIS (`homex.hci.homesis.host`) |
| coma.vn00c1.vn.infra | 443 | TCP/HTTPS | HCI COMA (`homex.hci.coma.host`) |
| bsl.vn00c1.vn.infra | 443 | TCP/HTTPS | HCI BSL (`homex.hci.bsl.host`) |
| prc.vn00c1.vn.infra | 443 | TCP/HTTPS | HCI PRC (`homex.hci.prc.host`) |
| clc.vn00c1.vn.infra | 443 | TCP/HTTPS | HCI CLC (`homex.hci.clc.host`) |
| tck.vn00c1.vn.infra | 443 | TCP/HTTPS | HCI TCK (`homex.hci.tck.host`) |
| dc.vn00c1.vn.infra | 443 | TCP/HTTPS | HCI DC (`homex.hci.dc.host`) |

Plus DNS egress to `kube-dns` (UDP/TCP 53) — required for Cilium `toFQDNs` enforcement.

## In-cluster dependencies — intentionally NOT in the external allow-list

These resolve to `*.svc.cluster.local` or internal Service names and are left to in-cluster
policy (eval = "skip internal"):

- `homex-redis-standalone.nprod-green-dev-homex.svc.cluster.local:6379` (Redis)
- `homex-rabbitmq.nprod-green-dev-homex.svc.cluster.local:5672` (RabbitMQ)
- `homex-samobile-service:8080`
- `homex-data-collector-service:8080`
- `homex-lds-saleapp:8080`

## Notes
- Policy is default-deny egress for the selected pods (only listed destinations allowed).
- `endpointSelector` uses `app: homex-contract-mngt`; adjust to match the deployment's actual pod labels.
- Oracle host uses an underscore (`dbhxvn_dev.hcnet.vn`) exactly as in the datasource URL.
