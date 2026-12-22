# samobile-service — egress policy summary

- **Project:** samobile-service
- **Namespace:** nprod-green-dev-homex
- **File:** `samobile-service.yml` (CiliumNetworkPolicy `allow-egress-samobile-service`)
- **Sources:** `application.yml` + `application-dev.yml`
- **Total external FQDN targets allowed:** 40

## Egress blocks (grouped by port/protocol)

### 443 / HTTPS (TLS, with serverNames/SNI) — 33 hosts
ads.vn00c1.vn.infra, api-dev.homecredit.vn, api-gateway.vn00c1.vn.infra,
api.dms.vn00c1.vn.infra, apigw-partner.homecredit.vn, bsl.vn00c1.vn.infra,
cab.vn00c1.vn.infra, cas-dev.homecredit.vn, cms-ws.vn00c1cs.vn.infra,
coma.vn00c1.vn.infra, commodity.vn00c1.vn.infra, csd.vn00c1.vn.infra,
homesis.vn00c1.vn.infra, hsotp.vn00c1.vn.infra, is-gen.vn00c1.vn.infra,
ism.vn00c1.vn.infra, kds.vn00c1.vn.infra, lion-stag.homecredit.vn,
ofs.vn00c1.vn.infra, pif.vn00c1.vn.infra, prc.vn00c1.vn.infra,
rtdm00test.vn.infra, sso.vn00c1.vn.infra, tck.vn00c1.vn.infra,
transaction-api-stag.homecredit.vn, www.homepaylater.vn,
pacent.nprod-green.apps-country-k8s-pdc-nonprod-green.hcnet.vn,
r48ho9j8d0.execute-api.ap-southeast-1.amazonaws.com,
kafka-nonprod-0/1/2.apps-country-k8s-pdc-nonprod-green.hcnet.vn (Kafka bootstrap, SASL_SSL on 443),
kafka-schema-nonprod.gw.apps-country-k8s-pdc-nonprod-green.hcnet.vn (schema registry)

### 80 / HTTP (plain TCP) — 1 host
ekyc-dev.homecredit.vn  (homex.ekyc.host is `http://`)

### 1521 / Oracle (TCP) — 1 host
dbhxvn_dev.hcnet.vn  (JDBC Oracle thin)

### 8081 / Schema Registry (TLS) — 2 hosts
cpschemareg01-vn00c1.vn.infra, cpschemareg02-vn00c1.vn.infra  (kafka-hci schema registry, https)

### 8090 / TCP — 1 host
apitragop.dienmaycholon.io.vn  (cao-phong partner, `http://...:8090`)

### 9092 / Kafka (TCP) — 3 hosts
cpkafka01/02/03-vn00c1.vn.infra  (kafka-hci bootstrap brokers)

## Notes / judgment calls

- **Removed false positive `cev.homecredit.vn`**: it only appears in a
  *commented-out* line (`#endpoint: https://cev.homecredit.vn/...`) in
  application.yml. The active dev `cev.endpoint` is
  `https://api-dev.homecredit.vn/cev-api/...`, already covered by the 443 block.
- **Skipped internal / in-cluster targets** (handled by intra-namespace + DNS
  default policies, not external egress):
  - Redis `homex-redis-standalone.nprod-green-dev-homex.svc.cluster.local`
  - RabbitMQ `homex-rabbitmq.nprod-green-dev-homex.svc.cluster.local`
  - All `http://homex-*:8080` microservices (lds, lead, contract-mngt,
    central-config, pos-mngt, allocation, data-collector).
- **No outbound proxy** is configured in these files, so partner calls
  (bao-kim, cao-phong, hpl, etc.) are allowed to their direct hosts rather than
  via a proxy block.
- **`${VAR}`-only hosts with no literal default** cannot be discovered from
  config — none were found missing here; all active hosts resolved to literals.
