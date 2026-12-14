---
name: k8s-network-policy
description: >-
  Generate a Cilium egress NetworkPolicy (CiliumNetworkPolicy) for a Kubernetes
  project by discovering the outbound domains and ports it calls. Give it a
  project name (e.g. samobile-service) and its Spring Boot config files
  (application.yml + application-<env>.yml) and it extracts external hosts,
  classifies them by port/protocol, and writes an allow-egress policy YAML named
  after the project. Use this skill whenever the user wants to create, build, or
  update a network policy, CiliumNetworkPolicy, CNP, egress rule, or firewall
  allow-list for a k8s service, or asks "what outbound domains does <project>
  call", "lock down egress for <project>", "allow this app to reach its
  dependencies", or mentions configuring network policy from an application.yml.
  Trigger even when the user says "netpol" or "egress policy" without naming
  Cilium explicitly.
---

# Kubernetes Egress Network Policy Generator

Generate a **CiliumNetworkPolicy** that allow-lists the external outbound traffic
(FQDN + port) a project needs, following the house rules in
`references/network-policy.md`.

The Cilium cluster here runs **deny-first**: once policies are applied, any egress
not explicitly allowed is dropped. So the policy you produce must cover every
real outbound dependency of the app, or the app breaks. Being precise matters.

## What this skill produces

An **egress-only** policy file named `<project>.yml`, e.g. `allow-egress-samobile-service`.
It does *not* produce the default-deny, DNS, or ingress policies — those are
cluster-wide defaults covered in the reference doc. If the user asks for those,
read `references/network-policy.md` and build them by hand.

## Inputs

1. **Project name** — e.g. `samobile-service` or `homex-samobile-service`.
2. **Config files** — the project's `application.yml` plus the env override
   (`application-dev.yml`, `application-qc.yml`, etc.). These are where outbound
   hosts are declared. The user will point you at them, or they live in the
   service's source repo under `src/main/resources/config/`.
3. **Namespace** (optional) — e.g. `nprod-green-dev-homex`. If you don't have it,
   check the project's ConfigMap (`config.yml` in homex-devops) for a
   `namespace:` field, or ask the user. The script emits a `<NAMESPACE>`
   placeholder if none is given — never guess silently.

## Workflow

### 1. Gather the config files

Ask for or locate `application.yml` and the relevant `application-<env>.yml`.
Both matter: the base file defines structure and the env file usually holds the
literal hostnames. Hosts defined only as `${ENV_VAR}` placeholders with no literal
default can't be discovered from config — flag these to the user so they can add
them manually.

### 2. Generate the policy with the bundled script

The extraction is deterministic (parse URLs, JDBC strings, bootstrap lists;
classify by port; group into egress blocks), so use the script rather than doing
it by hand — it's faster and won't miss a host:

```bash
python3 scripts/generate_policy.py \
  --project <project-name> \
  --namespace <namespace-or-omit> \
  --output-dir <output-folder> \
  path/to/application.yml path/to/application-dev.yml
```

It writes `<output-folder>/<project-name>.yml` and prints the policy. What it
does under the hood:

- **`https://host[:port]`** → TLS egress. Default port 443. Emits `toFQDNs` +
  `toPorts` + `serverNames` (Cilium needs `serverNames` for TLS/SNI visibility).
- **`http://host:port`** → plain TCP egress at that port, no `serverNames`.
- **`jdbc:oracle:thin:@//host:1521/...`** → Oracle, TCP port 1521.
- **Bare `host:port` lists** (Kafka brokers, schema registry) → TCP at that port.
- **Skips internal traffic**: `*.svc.cluster.local`, bare service names with no
  dot (in-cluster calls like `homex-pos-mngt:8080`), and `localhost`. Those are
  handled by the default intra-namespace and DNS policies, not external egress.

### 3. Review the output against the house rules

The script is a strong first pass, but read the result with judgment — read
`references/network-policy.md` for the authoritative patterns and apply these
checks:

- **Protocol grouping**: the reference doc groups egress blocks by protocol/port
  (one block for 443/HTTPS, one for Oracle 1521, one for a proxy port, etc.).
  The script already does this; confirm it reads cleanly.
- **Missing hosts**: did any dependency rely on a `${VAR}` with no literal? Add it.
- **Proxy / partner calls**: traffic to partners often goes through a proxy
  (e.g. `proxy-server.homecredit.vn:8080`) rather than directly. If the app uses
  an outbound proxy, the real egress target is the proxy host+port, not the
  partner FQDN — adjust accordingly (see the proxy block in the reference doc).
- **Server names for TLS**: any 443/HTTPS block should carry `serverNames`.

### 4. Hand back the file

Tell the user where the file was written and summarise what's allowed (a short
"N HTTPS hosts, Oracle, Kafka on 9092, …"). If you used a `<NAMESPACE>`
placeholder, remind them to fill it in.

## Example

**Input:** project `samobile-service`, files `application.yml` + `application-dev.yml`,
namespace `nprod-green-dev-homex`.

**Command:**
```bash
python3 scripts/generate_policy.py --project samobile-service \
  --namespace nprod-green-dev-homex --output-dir ./out \
  application.yml application-dev.yml
```

**Output** (`./out/samobile-service.yml`, abridged):
```yaml
---
apiVersion: cilium.io/v2
kind: CiliumNetworkPolicy
metadata:
  name: allow-egress-samobile-service
  namespace: nprod-green-dev-homex
spec:
  description: Allow egress from samobile-service to approved external FQDNs
  endpointSelector: {}
  egress:
  - toFQDNs: # HTTPS
    - matchName: cas-dev.homecredit.vn
    - matchName: pif.vn00c1.vn.infra
    toPorts:
    - ports:
      - port: "443"
        protocol: TCP
      serverNames:
      - cas-dev.homecredit.vn
      - pif.vn00c1.vn.infra
  - toFQDNs: # Oracle database (TCP)
    - matchName: dbhxvn_dev.hcnet.vn
    toPorts:
    - ports:
      - port: "1521"
        protocol: TCP
```

## Reference

`references/network-policy.md` — the authoritative CiliumNetworkPolicy guide for
this cluster (default-deny, DNS, Kong/Nginx ingress, egress patterns, and the
rule that heavy-egress apps should be split into multiple files grouped by
protocol). Read it whenever you need a policy type beyond the egress one this
script generates, or to double-check a pattern.
