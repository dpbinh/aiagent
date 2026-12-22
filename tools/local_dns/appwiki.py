#!/usr/bin/env python3
"""appwiki: route http://<name>.localhost to podman-published ports via a Caddy container.

Open http://appwiki.localhost:8080 after `up`.

Usage: ./appwiki.py [gen|up|down]   (default: up)
"""
import itertools
import json
import re
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CONFIG = ROOT / "services.toml"
BUILD = ROOT / "build"
WWW = ROOT / "www"

DOMAIN = "localhost"
WIKI_NAME = "appwiki"
CADDY_CONTAINER = "appwiki-caddy"
CADDY_IMAGE = "docker.io/library/caddy:2-alpine"
# macOS/rootless podman cannot publish ports < 1024 on 127.0.0.1, so URLs carry this port.
PUBLIC_PORT = 8080
LISTEN = f"127.0.0.1:{PUBLIC_PORT}"
UPSTREAM_HOST = "host.containers.internal"
KINDS = ("web", "api")
NAME_RE = re.compile(r"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")


def public_url(name):
    return f"http://{name}.{DOMAIN}:{PUBLIC_PORT}"


def sanitize(name):
    """Turn a container name into a DNS label, e.g. 'release_web_1' -> 'release-web'."""
    name = re.sub(r"[_-]\d+$", "", name.lower())
    name = re.sub(r"[^a-z0-9-]+", "-", name)
    return re.sub(r"-{2,}", "-", name).strip("-")[:63].strip("-")


def unique_name(base, port, taken, with_port=False):
    """Pick an unused, non-reserved DNS label (<= 63 chars) from base, adding -<port>[-N] as needed."""
    suffixes = itertools.chain([] if with_port else [""], [f"-{port}"],
                               (f"-{port}-{i}" for i in itertools.count(2)))
    for suffix in suffixes:
        name = base[:63 - len(suffix)].rstrip("-") + suffix
        if name not in taken and name != WIKI_NAME:
            return name


def _set_of(cfg, key, typ):
    value = cfg.get(key, [])
    if not isinstance(value, list) or not all(type(v) is typ for v in value):
        sys.exit(f"services.toml: '{key}' must be a list of {typ.__name__}")
    return set(value)


def load_config(path=CONFIG):
    with open(path, "rb") as f:
        cfg = tomllib.load(f)
    services = cfg.get("services", {})
    seen_ports = {}
    for name, spec in services.items():
        if not NAME_RE.match(name) or name == WIKI_NAME:
            sys.exit(f"services.toml: invalid or reserved service name '{name}'")
        port = spec.get("port")
        if type(port) is not int or not 1 <= port <= 65535:
            sys.exit(f"services.toml: [services.{name}] needs an integer 'port' in 1-65535")
        if spec.get("kind", "web") not in KINDS:
            sys.exit(f"services.toml: [services.{name}] kind must be one of {KINDS}")
        if spec["port"] in seen_ports:
            sys.exit(f"services.toml: port {spec['port']} used by both '{seen_ports[spec['port']]}' and '{name}'")
        seen_ports[spec["port"]] = name
    return services, _set_of(cfg, "ignore_containers", str), _set_of(cfg, "ignore_ports", int)


def discover(ps_json):
    """Flatten `podman ps -a --format json` output into one entry per published TCP host port."""
    ports = []
    for c in ps_json:
        cname = (c.get("Names") or ["?"])[0]
        for p in c.get("Ports") or []:
            if p.get("protocol", "tcp") != "tcp" or not p.get("host_port"):
                continue
            for i in range(p.get("range") or 1):
                ports.append({
                    "container": cname,
                    "image": c.get("Image", ""),
                    "state": c.get("State", "unknown"),
                    "host_port": p["host_port"] + i,
                })
    return ports


def podman_ports():
    try:
        out = subprocess.run(["podman", "ps", "-a", "--format", "json"],
                             capture_output=True, text=True, check=True).stdout
        return discover(json.loads(out or "[]"))
    except (OSError, subprocess.CalledProcessError, json.JSONDecodeError) as e:
        print(f"warning: podman discovery failed, using services.toml only ({e})", file=sys.stderr)
        return []


def merge(mapped, discovered, ignore=frozenset(), ignore_ports=frozenset()):
    """Combine the mapping with discovered ports. Mapped names win; leftovers become auto services."""
    by_port = {}
    for p in discovered:
        if p["container"] in ignore or p["host_port"] in ignore_ports:
            continue
        # `ps -a` may list an old exited container on the same port; the running one wins.
        current = by_port.get(p["host_port"])
        if current is None or (p["state"] == "running" and current["state"] != "running"):
            by_port[p["host_port"]] = p
    services = {}
    for name, spec in mapped.items():
        found = by_port.pop(spec["port"], {})
        services[name] = {
            "name": name,
            "title": spec.get("title", name),
            "kind": spec.get("kind", "web"),
            "port": spec["port"],
            "container": spec.get("container") or found.get("container", ""),
            "image": found.get("image", ""),
            "state": found.get("state", "unknown"),
            "auto": False,
        }

    per_container = {}
    for p in by_port.values():
        per_container.setdefault(p["container"], []).append(p)
    for cname, ports in sorted(per_container.items()):
        base = sanitize(cname) or "svc"
        for p in sorted(ports, key=lambda x: x["host_port"]):
            name = unique_name(base, p["host_port"], services, with_port=len(ports) > 1)
            services[name] = {
                "name": name,
                "title": cname,
                "kind": "api" if "mcp" in name else "web",
                "port": p["host_port"],
                "container": cname,
                "image": p["image"],
                "state": p["state"],
                "auto": True,
            }

    for s in services.values():
        s["url"] = public_url(s["name"])
    return sorted(services.values(), key=lambda s: (s["kind"], s["name"]))


def render_caddyfile(services):
    probes, sites = [], []
    for s in services:
        upstream = f"{UPSTREAM_HOST}:{s['port']}"
        # Any HTTP answer from the upstream means "up"; Caddy's own 502/504 means "down".
        probes.append(f"""\thandle /_probe/{s['name']} {{
\t\trewrite * /
\t\treverse_proxy {upstream} {{
\t\t\ttransport http {{
\t\t\t\tdial_timeout 2s
\t\t\t\tresponse_header_timeout 3s
\t\t\t}}
\t\t\t@answered status 1xx 2xx 3xx 4xx 5xx
\t\t\thandle_response @answered {{
\t\t\t\trespond "up" 200
\t\t\t}}
\t\t}}
\t}}
""")
        sites.append(f"http://{s['name']}.{DOMAIN} {{\n\treverse_proxy {upstream}\n}}\n")

    return f"""# Generated by appwiki.py - do not edit; edit services.toml instead.
{{
\tauto_https off
}}

http://{WIKI_NAME}.{DOMAIN} {{
\theader Cache-Control no-store
\thandle /services.json {{
\t\troot * /etc/caddy
\t\tfile_server
\t}}
{"".join(probes)}\thandle {{
\t\troot * /srv/www
\t\tfile_server
\t}}
}}

{chr(10).join(sites)}
:80 {{
\tredir {public_url(WIKI_NAME)}/?missing={{host}} 302
}}
"""




def gen():
    mapped, ignore, ignore_ports = load_config()
    services = merge(mapped, podman_ports(), ignore | {CADDY_CONTAINER}, ignore_ports)
    BUILD.mkdir(exist_ok=True)
    # Write in place: a rename leaves a stale entry in the podman-machine virtiofs mount.
    (BUILD / "Caddyfile").write_text(render_caddyfile(services))
    (BUILD / "services.json").write_text(json.dumps(services, indent=2))
    for s in services:
        tag = " (auto)" if s["auto"] else ""
        print(f"  {s['url']:<45} -> :{s['port']:<6} {s['state']:<8} {s['container']}{tag}")
    return services


def podman(*args, check=True):
    return subprocess.run(["podman", *args], text=True, capture_output=True, check=check)


def up():
    gen()
    state = podman("inspect", "-f", "{{.State.Running}}", CADDY_CONTAINER, check=False).stdout.strip()
    if state == "true":
        result = podman("exec", CADDY_CONTAINER, "caddy", "reload",
                        "--config", "/etc/caddy/Caddyfile", check=False)
        verb, action = "reload", "reloaded"
    else:
        podman("rm", "-f", CADDY_CONTAINER, check=False)
        result = podman("run", "-d", "--name", CADDY_CONTAINER, "-p", f"{LISTEN}:80",
                        "-v", f"{BUILD}:/etc/caddy:ro", "-v", f"{WWW}:/srv/www:ro",
                        CADDY_IMAGE, check=False)
        verb, action = "start", "started"
    if result.returncode != 0:
        sys.exit(f"error: failed to {verb} {CADDY_CONTAINER}:\n{result.stderr.strip()}")
    print(f"{CADDY_CONTAINER} {action} -> {public_url(WIKI_NAME)}")


def down():
    podman("rm", "-f", CADDY_CONTAINER, check=False)
    print(f"{CADDY_CONTAINER} removed")


def main(argv):
    commands = {"gen": gen, "up": up, "down": down}
    cmd = argv[1] if len(argv) > 1 else "up"
    if cmd not in commands:
        sys.exit(__doc__)
    commands[cmd]()


if __name__ == "__main__":
    main(sys.argv)
