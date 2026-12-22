# appwiki

Friendly local domains for podman containers: `http://<name>.localhost:8080` → host port, plus a
directory page at **http://appwiki.localhost:8080** (search, live up/down status, container/image/port).

Caddy runs in a podman container (`appwiki-caddy`, bound to `127.0.0.1:8080`). `*.localhost`
resolves to 127.0.0.1 natively, so no DNS or `/etc/hosts` changes are needed.

## Usage

```sh
./appwiki.py up     # generate config, start Caddy (or hot-reload if running)
./appwiki.py gen    # only regenerate build/Caddyfile and build/services.json
./appwiki.py down   # remove the Caddy container
python3 -m unittest # run tests
```

Not auto-started: run `./appwiki.py up` again after `podman machine start`.

## Adding / renaming a service

Edit `services.toml` (key = subdomain, `port` = published host port, optional `title`, `kind = "api"`),
then `./appwiki.py up`. Containers with published TCP ports that aren't mapped are auto-detected
(name = sanitized container name, `-<port>` suffix for multi-port containers). Exclude ports or
containers from auto-detection with `ignore_ports` / `ignore_containers` (mapped services are always kept).

## Notes

- Port 8080, not 80: podman machine on macOS cannot publish ports < 1024 on 127.0.0.1.
- Status: the page polls `/_probe/<name>`; any HTTP response from the upstream counts as up.
- Routes are regenerated only on `up`/`gen`; status updates live.
