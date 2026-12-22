# Shared Playwright server

One container with Chromium that all projects connect to, so each project image only needs the `playwright` pip/npm client (no bundled browsers).

## Run

```
docker compose up -d
```

- From the host: `ws://127.0.0.1:3000/`
- From another container: join the `playwright-net` network and use `ws://playwright-server:3000/`

## Client usage

Python:
```python
b = p.chromium.connect(os.environ.get("PLAYWRIGHT_WS", "ws://playwright-server:3000/"))
```

Docker Compose project:
```yaml
services:
  app:
    environment:
      PLAYWRIGHT_WS: ws://playwright-server:3000/
    networks: [playwright-net]
networks:
  playwright-net:
    external: true
```

## Rules

- Client `playwright` version must equal the server version (currently `1.65.1`). Bump both the image tag and the `npx playwright@<ver>` in `docker-compose.yml` together, then update clients.
- No authentication: keep the port bound to `127.0.0.1` / the internal network only.
- Pages load from this container, so it needs network/VPN access to the target sites.
- Each `connect` gets an isolated browser; all clients share this container's CPU/RAM.
