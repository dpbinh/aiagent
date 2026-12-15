Tài liệu này hỗ trợ từng Functional Team tạo CiliumNetworkPolicy nhằm xác định lưu lượng truy cập vào và ra trong namespace của từng ứng dụng mà họ sở hữu.

Important note
Mọi dropped traffics nên được xem là hành vi bất thường hoặc có ảnh hưởng tới chức năng của application, cần có cảnh báo cho tất cả sự kiện này.
Khi push policy sẽ apply ngay lập tức và chặn các traffic không dược allow.
Việc chặn Applications namespaces gọi vào System namespaces sẽ được apply by default
Namespace nprod-green-clientzone-services được sử dụng để làm example trong document này.

Default rules
The deny first rule
Mọi FT namespace đều phải apply 2 rules này để đảm bảo principle deny first cho toàn bộ hệ thống.
Rule bên dưới sẽ làm 2 việc:

Chặn toàn bộ traffic inbound vào namespace nprod-green-clientzone-services.
Chặn toàn bộ traffic outbound từ namespace nprod-green-clientzone-services.

apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: default-deny
  namespace: nprod-green-clientzone-services
spec:
  description: Default deny all ingress/egress for every pod in the namespace
  endpointSelector: {}
  enableDefaultDeny:
    ingress: true
    egress: true
  ingress:
  - {}
  egress:
  - {}
The DNS rule
Để application có thể hoạt động bình thường thì DNS là thứ không thế thiếu, rule bên dưới sẽ allow namespace namespace nprod-green-clientzone-services có thể gọi tới DNS service của Kubernetes cluster.


apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: allow-dns
  namespace: nprod-green-clientzone-services
spec:
  description: Allow DNS to CoreDNS; L7 DNS visibility is required for toFQDNs rules
  endpointSelector: {}
  egress:
  - toEndpoints:
    - matchLabels:
        k8s:io.kubernetes.pod.namespace: kube-system
        k8s:k8s-app: kube-dns
    toPorts:
    - ports:
      - port: "53"
        protocol: UDP
      - port: "53"
        protocol: TCP
      rules:
        dns:
        - matchPattern: "*"
Customize rules for each applications
Allow ingress from Kong and Nginx
Đối với các applications có expose cho user sử dụng, cần phải allow inbound traffic từ kong-gw và nginx-ingress vào port cung cấp dịch vụ của pod

Kong example
Phần rules.http nên input tất cả hostname mà application phục vụ để đảm bảo không bị giả mạo host header.


apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: allow-ingress-kong
  namespace: nprod-green-clientzone-services
spec:
  description: Allow only Host agentx.example.com from apigw Kong
  endpointSelector: {}
  ingress:
  - fromEndpoints:
    - matchLabels:
        k8s:io.kubernetes.pod.namespace: kong-system
        app.kubernetes.io/name: kong
        app.kubernetes.io/instance: apigw
    toPorts:
    - ports:
      - port: "8080"
        protocol: TCP
      - port: "3000"
        protocol: TCP
      rules:
        http:
        - host: online-dev\.gw\.apps-country-k8s-pdc-nonprod-green\.hcnet\.vn
        - host: online-dev\.homecredit\.vn
        - host: online-uat\.homecredit\.vn
        - host: online-uat\.gw\.apps-country-k8s-pdc-nonprod-green\.hcnet\.vn
        - host: clz-service-dev\.homecredit\.vn
        - host: clz-service-dev\.gw\.apps-country-k8s-pdc-nonprod-green\.hcnet\.vn
        - host: clz-service-uat\.homecredit\.vn
        - host: clz-service-uat\.gw\.apps-country-k8s-pdc-nonprod-green\.hcnet\.vn
Nginx-ingress example
Phần rules.http nên input tất cả hostname mà application phục vụ để đảm bảo không bị giả mạo host header.


apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: allow-ingress-nginx
  namespace: nprod-green-clientzone-services
spec:
  description: Allow only Host agentx.example.com from nginx-ingress
  endpointSelector: {}
  ingress:
  - fromEndpoints:
    - matchLabels:
        k8s:io.kubernetes.pod.namespace: ingress-nginx-system
        app.kubernetes.io/name: ingress-nginx
        app.kubernetes.io/instance: platform
    toPorts:
    - ports:
      - port: "8080"
        protocol: TCP
      - port: "3000"
        protocol: TCP
      rules:
        http:
        - host: clz-service\.apps-country-k8s-pdc-nonprod-green\.hcnet\.vn
        - host: esign-gateway\.apps-country-k8s-pdc-nonprod-green\.hcnet\.vn
Allow egress from your application pods
Applications có thể cần phải gọi tới databases, proxy, và các services khác để có thể hoạt động, FT cần cấu hình để allow các outbound traffics này.


apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: allow-egress-external
  namespace: nprod-green-clientzone-services
spec:
  description: Allow egress to approved external FQDNs
  endpointSelector: {}
  egress:
  - toFQDNs: # phần này là cấu hình để allow app gọi outbound https tới các hostname khác
    - matchName: esign2-api-stag.homecredit.vn
    - matchName: clz-service-uat.homecredit.vn
    - matchName: oapi-platform-partner.homecredit.vn
    - matchName: api-dev.homecredit.vn
    - matchName: clz-service-dev.homecredit.vn
    - matchName: auth.vn.hcgma.com
    - matchName: online-uat.homecredit.vn
    - matchName: sso.vn00c1.vn.infra
    - matchName: pif.vn00c1.vn.infra
    - matchName: cab.vn00c1.vn.infra
    - matchName: bsl.vn00c1.vn.infra
    - matchName: api.dms.vn00c1.vn.infra
    toPorts:
    - ports:
      - port: "443"
        protocol: TCP
      serverNames:
      - esign2-api-stag.homecredit.vn
      - clz-service-uat.homecredit.vn
      - oapi-platform-partner.homecredit.vn
      - api-dev.homecredit.vn
      - clz-service-dev.homecredit.vn
      - auth.vn.hcgma.com
      - online-uat.homecredit.vn
      - sso.vn00c1.vn.infra
      - pif.vn00c1.vn.infra
      - cab.vn00c1.vn.infra
      - bsl.vn00c1.vn.infra
      - api.dms.vn00c1.vn.infra
  - toFQDNs: # phần này là cấu hình để allow app gọi outbound TCP tới oracle database
    - matchName: mobile_dev.hcnet.vn
    - matchName: mobile_tst.hcnet.vn
    toPorts:
    - ports:
      - port: "1521"
        protocol: TCP
  - toFQDNs: # phần này là cấu hình để allow app gọi outbound TCP tới proxy để đi tới đối tác
    - matchName: proxy-server.homecredit.vn
    toPorts:
    - ports:
      - port: "8080"
        protocol: TCP
Nếu applications có nhiều outbound traffic thì nên chia nhỏ thành nhiều file, nhóm theo protcol.