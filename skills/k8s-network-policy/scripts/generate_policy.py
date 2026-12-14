#!/usr/bin/env python3
"""Generate a Cilium egress NetworkPolicy from Spring Boot application*.yml files.

Scans one or more application.yml / application-<env>.yml files for outbound
hosts (HTTPS/HTTP URLs, Oracle JDBC URLs, Kafka/schema-registry bootstrap lists,
bare host:port endpoints), classifies them by port/protocol, and emits a
CiliumNetworkPolicy that allows egress to those external FQDNs.

Internal cluster traffic (*.svc.cluster.local, bare service names without a dot,
localhost) is intentionally skipped — that is covered by intra-namespace and
DNS policies, not by external-FQDN egress rules.

Usage:
    python generate_policy.py --project <name> --namespace <ns> \
        --output-dir <dir> app.yml app-dev.yml

If --namespace is omitted the script prints a <NAMESPACE> placeholder so the
caller can fill it in from the project's ConfigMap.
"""
import argparse
import os
import re
import sys

# Hosts/ports we never want in an external-FQDN egress policy.
SKIP_SUFFIXES = (".svc.cluster.local",)
SKIP_EXACT = {"localhost", "127.0.0.1", "0.0.0.0", "::1"}

# A hostname must contain a dot (FQDN) to be an external target. Bare names like
# "homex-pos-mngt" are in-cluster service names handled by intra-namespace rules.
JDBC_ORACLE = re.compile(r"jdbc:oracle:thin:@//([A-Za-z0-9_.-]+):(\d+)")
URL = re.compile(r"(https?)://([A-Za-z0-9_.-]+)(?::(\d+))?")
# Bare host:port tokens (e.g. Kafka bootstrap lists). Host must look like an FQDN.
HOSTPORT = re.compile(r"(?<![/@\w.])([A-Za-z0-9](?:[A-Za-z0-9_.-]*[A-Za-z0-9]))\.([A-Za-z0-9_.-]+):(\d+)")


def is_external(host):
    host = host.lower()
    if host in SKIP_EXACT:
        return False
    if any(host.endswith(s) for s in SKIP_SUFFIXES):
        return False
    if "${" in host or "}" in host:
        return False
    if "." not in host:  # bare in-cluster service name
        return False
    return True


def add(targets, host, port, tls):
    """Record a (host, port) target, preferring TLS=True if seen either way."""
    host = host.lower().rstrip(".")
    if not is_external(host):
        return
    key = (host, int(port))
    targets[key] = targets.get(key, False) or tls


def extract(text, targets):
    # Strip ${...} placeholders so a literal default next to them is still seen,
    # but the placeholder itself can't masquerade as a host.
    for raw in text.splitlines():
        line = raw
        # 1) Oracle JDBC URLs -> TCP, no TLS/SNI.
        for m in JDBC_ORACLE.finditer(line):
            add(targets, m.group(1), m.group(2), tls=False)
        oracle_spans = [m.span() for m in JDBC_ORACLE.finditer(line)]

        # 2) http(s) URLs. https -> 443 default + TLS; http -> 80 default.
        url_spans = []
        for m in URL.finditer(line):
            scheme, host, port = m.group(1), m.group(2), m.group(3)
            if port is None:
                port = "443" if scheme == "https" else "80"
            tls = scheme == "https" or port == "443"
            add(targets, host, port, tls)
            url_spans.append(m.span())

        # 3) Bare host:port tokens not already inside a URL/JDBC match.
        taken = oracle_spans + url_spans
        for m in HOSTPORT.finditer(line):
            s, e = m.span()
            if any(ts <= s < te for ts, te in taken):
                continue
            host = m.group(1) + "." + m.group(2)
            port = m.group(3)
            add(targets, host, port, tls=(port == "443"))


def build_policy(project, namespace, targets):
    # Group hosts by port. Within a port, remember whether any host used TLS so
    # we know to emit serverNames (needed for Cilium TLS/SNI visibility).
    by_port = {}
    for (host, port), tls in sorted(targets.items()):
        grp = by_port.setdefault(port, {"hosts": [], "tls": False})
        grp["hosts"].append(host)
        grp["tls"] = grp["tls"] or tls

    ns = namespace or "<NAMESPACE>"
    lines = [
        "---",
        "apiVersion: cilium.io/v2",
        "kind: CiliumNetworkPolicy",
        "metadata:",
        f"  name: allow-egress-{project}",
        f"  namespace: {ns}",
        "spec:",
        f"  description: Allow egress from {project} to approved external FQDNs",
        "  endpointSelector: {}",
        "  egress:",
    ]

    if not by_port:
        lines.append("  # No external FQDN targets found in the provided config files.")
        lines.append("  []")
        return "\n".join(lines) + "\n"

    # Emit one egress block per port, ascending, with HTTPS (443) first for readability.
    for port in sorted(by_port, key=lambda p: (p != 443, p)):
        grp = by_port[port]
        hosts = sorted(set(grp["hosts"]))
        tls = grp["tls"]
        comment = {
            443: "HTTPS",
            1521: "Oracle database (TCP)",
        }.get(port, f"TCP port {port}")
        lines.append(f"  - toFQDNs: # {comment}")
        for h in hosts:
            lines.append(f"    - matchName: {h}")
        lines.append("    toPorts:")
        lines.append("    - ports:")
        lines.append(f'      - port: "{port}"')
        lines.append("        protocol: TCP")
        if tls:
            lines.append("      serverNames:")
            for h in hosts:
                lines.append(f"      - {h}")

    return "\n".join(lines) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--project", required=True, help="Project name, e.g. homex-samobile-service")
    ap.add_argument("--namespace", default=None, help="Target namespace; placeholder used if omitted")
    ap.add_argument("--output-dir", default=".", help="Directory to write the policy file into")
    ap.add_argument("files", nargs="+", help="application*.yml files to scan")
    args = ap.parse_args()

    targets = {}
    for path in args.files:
        if not os.path.isfile(path):
            print(f"warning: file not found: {path}", file=sys.stderr)
            continue
        with open(path, encoding="utf-8", errors="replace") as fh:
            extract(fh.read(), targets)

    policy = build_policy(args.project, args.namespace, targets)

    os.makedirs(args.output_dir, exist_ok=True)
    out_path = os.path.join(args.output_dir, f"{args.project}.yml")
    with open(out_path, "w", encoding="utf-8") as fh:
        fh.write(policy)

    # Report to stderr so stdout stays clean if piped.
    print(f"Wrote {out_path} ({len(targets)} external targets)", file=sys.stderr)
    print(policy)


if __name__ == "__main__":
    main()
