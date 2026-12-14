# homex-contract-mngt egress network policy — allow-list notes

Project: homex-contract-mngt
Namespace: nprod-green-dev-homex
Policy file: homex-contract-mngt.yml (CiliumNetworkPolicy, egress-only)
Source config: application.yml + application-dev.yml

## Allowed egress

### HTTPS / 443 TCP (11 FQDNs, with serverNames for SNI)
- api.dms.vn00c1.vn.infra        (dms.host)
- sso.vn00c1.vn.infra            (dms access-token-uri + ssov2 accessTokenUri)
- cas-dev.homecredit.vn          (cas.domain)
- pif.vn00c1.vn.infra            (homex.hci.pif.host)
- homesis.vn00c1.vn.infra        (homex.hci.homesis.host)
- coma.vn00c1.vn.infra           (homex.hci.coma.host)
- bsl.vn00c1.vn.infra            (homex.hci.bsl.host)
- prc.vn00c1.vn.infra            (homex.hci.prc.host)
- clc.vn00c1.vn.infra            (homex.hci.clc.host)
- tck.vn00c1.vn.infra            (homex.hci.tck.host)
- dc.vn00c1.vn.infra             (homex.hci.dc.host)

### Oracle database / 1521 TCP
- dbhxvn_dev.hcnet.vn            (spring.datasource.url jdbc:oracle:thin)

## Skipped (internal / not external egress — handled by intra-namespace + DNS defaults)
- http://homex-samobile-service:8080         (homex.internal.application-service)
- http://homex-data-collector-service:8080   (homex.internal.dcs)
- http://homex-lds-saleapp:8080              (homex.internal.salesapp)
- homex-redis-standalone.nprod-green-dev-homex.svc.cluster.local:6379
- homex-rabbitmq.nprod-green-dev-homex.svc.cluster.local:5672

## Review adjustments
- Removed a false positive: `docs.spring.io:80`. The script picked it up from a
  documentation URL in config file comments (Spring Boot reference link), not a
  real runtime dependency. Dropped from the final policy.

## Summary
11 HTTPS hosts on 443 (with serverNames) + Oracle DB on 1521.
All in-cluster service calls, Redis, and RabbitMQ are intra-namespace and excluded.
