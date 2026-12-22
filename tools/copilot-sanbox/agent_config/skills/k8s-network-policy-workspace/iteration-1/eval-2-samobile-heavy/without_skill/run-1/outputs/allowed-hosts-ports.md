# samobile-service — Egress CiliumNetworkPolicy — Allowed hosts/ports

Namespace: nprod-green-dev-homex
Policy file: samobile-service.yml
Pod selector: app=samobile-service

Discovered from Spring Boot config:
- src/main/resources/config/application.yml (property keys / paths)
- src/main/resources/config/application-dev.yml (actual host values)

## DNS
- kube-dns (kube-system) UDP/TCP 53 — required so Cilium can resolve toFQDNs.

## In-cluster dependencies (same namespace, toEndpoints)
- homex-redis-standalone.nprod-green-dev-homex.svc.cluster.local — TCP 6379 (spring.redis)
- homex-rabbitmq.nprod-green-dev-homex.svc.cluster.local — TCP 5672 (spring.rabbitmq)
- homex-* internal microservices (homex-lds-saleapp, homex-lds-lead, homex-contract-mngt,
  homex-central-config-service, homex-pos-mngt, homex-lds-allocation,
  homex-data-collector-service) — TCP 8080

## External HTTPS (TCP 443)
- ads.vn00c1.vn.infra                (ads.endpoint)
- cas-dev.homecredit.vn              (cas.domain)
- hsotp.vn00c1.vn.infra              (otpRestService.host)
- sso.vn00c1.vn.infra                (dms access-token-uri, hci.ssov2, external.sso-v2)
- api.dms.vn00c1.vn.infra            (dms.host)
- bsl.vn00c1.vn.infra                (bsl.host, hci.bsl.host)
- apigw-partner.homecredit.vn        (openApi.endpoint, bao-kim.host)
- pif.vn00c1.vn.infra                (hci.pif.host)
- cms-ws.vn00c1cs.vn.infra           (hci.cms.host, :443)
- ofs.vn00c1.vn.infra                (hci.ofs.host)
- homesis.vn00c1.vn.infra            (hci.homesis.host)
- commodity.vn00c1.vn.infra          (hci.commodity.host)
- coma.vn00c1.vn.infra               (hci.coma.host)
- cab.vn00c1.vn.infra                (hci.cabinet.host)
- ism.vn00c1.vn.infra                (hci.ism.host)
- is-gen.vn00c1.vn.infra             (hci.is.host)
- prc.vn00c1.vn.infra                (hci.prc.host)
- rtdm00test.vn.infra                (hci.rtdm.host)
- csd.vn00c1.vn.infra                (hci.csd.host)
- api-gateway.vn00c1.vn.infra        (hci.gateway.host)
- tck.vn00c1.vn.infra                (hci.tck.host)
- kds.vn00c1.vn.infra                (external.kds.host)
- api-dev.homecredit.vn              (external.dlc.host, cev.endpoint)
- lion-stag.homecredit.vn            (external.hpl.host)
- transaction-api-stag.homecredit.vn (external.hpl-transaction.host)
- www.homepaylater.vn                (hpl success/failed url)
- pacent.nprod-green.apps-country-k8s-pdc-nonprod-green.hcnet.vn (partner-onboarding.url)
- r48ho9j8d0.execute-api.ap-southeast-1.amazonaws.com (trackSession.endpoint, AWS API GW)
- kafka-nonprod-0/1/2.apps-country-k8s-pdc-nonprod-green.hcnet.vn (kafka.host, :443)
- kafka-schema-nonprod.gw.apps-country-k8s-pdc-nonprod-green.hcnet.vn (kafka schema.registry.url)

## External HTTP (TCP 80)
- ekyc-dev.homecredit.vn              (homex.ekyc.host, http://)

## Oracle DB (TCP 1521)
- dbhxvn_dev.hcnet.vn                 (spring.datasource.url jdbc:oracle:thin)

## Cao Phong payment API (TCP 8090)
- apitragop.dienmaycholon.io.vn       (external.cao-phong.host, http://...:8090)

## HCI Kafka brokers (TCP 9092)
- cpkafka01-vn00c1.vn.infra
- cpkafka02-vn00c1.vn.infra
- cpkafka03-vn00c1.vn.infra           (kafka-hci.host)

## HCI Kafka schema registry (TCP 8081)
- cpschemareg01-vn00c1.vn.infra
- cpschemareg02-vn00c1.vn.infra       (kafka-hci.schema-registry.url)

Notes:
- Ports inferred from URL scheme/explicit port: https=443, http=80, explicit :PORT honored.
- Internal Spring config also references homex-* services via http://name:8080 cluster DNS;
  these are covered by the same-namespace toEndpoints rule, not toFQDNs.
