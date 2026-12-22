import os
import tempfile
import unittest
from pathlib import Path

import appwiki


def container(name, ports, state="running", image="img"):
    return {"Names": [name], "Image": image, "State": state, "Ports": ports}


def port(host, proto="tcp", rng=1):
    return {"host_ip": "", "container_port": 80, "host_port": host, "range": rng, "protocol": proto}


class SanitizeTest(unittest.TestCase):
    def test_compose_name(self):
        self.assertEqual(appwiki.sanitize("release_work_flow_release-web_1"), "release-work-flow-release-web")

    def test_invalid_chars_collapse_and_trim(self):
        self.assertEqual(appwiki.sanitize("__My..App__"), "my-app")

    def test_length_limit(self):
        self.assertEqual(len(appwiki.sanitize("a" * 100)), 63)


class DiscoverTest(unittest.TestCase):
    def test_skips_udp_and_unpublished_and_expands_ranges(self):
        ps = [container("c", [port(5000, rng=2), port(53, proto="udp"), port(0)])]
        self.assertEqual([p["host_port"] for p in appwiki.discover(ps)], [5000, 5001])


class MergeTest(unittest.TestCase):
    def setUp(self):
        self.discovered = appwiki.discover([
            container("release_web_1", [port(8000)]),
            container("rabbit", [port(15672), port(5672)], state="exited"),
            container("jira-mcp", [port(8002)]),
            container("appwiki-caddy", [port(8080)]),
        ])

    def by_name(self, services):
        return {s["name"]: s for s in services}

    def test_mapped_entry_enriched_from_podman(self):
        out = self.by_name(appwiki.merge({"release": {"port": 8000}}, self.discovered))
        self.assertEqual(out["release"]["container"], "release_web_1")
        self.assertFalse(out["release"]["auto"])
        self.assertNotIn("release-web", out)

    def test_mapped_entry_without_container_is_kept(self):
        out = self.by_name(appwiki.merge({"ghost": {"port": 9999}}, []))
        self.assertEqual(out["ghost"]["state"], "unknown")
        self.assertEqual(out["ghost"]["url"], "http://ghost.localhost:8080")

    def test_auto_detect_multi_port_mcp_and_ignores(self):
        out = self.by_name(appwiki.merge({}, self.discovered, {"appwiki-caddy"}, {5672}))
        self.assertEqual(set(out), {"release-web", "rabbit", "jira-mcp"})
        self.assertEqual(out["jira-mcp"]["kind"], "api")
        self.assertEqual(out["rabbit"]["state"], "exited")

    def test_multi_port_container_gets_port_suffix(self):
        out = self.by_name(appwiki.merge({}, self.discovered, {"appwiki-caddy"}))
        self.assertIn("rabbit-15672", out)
        self.assertIn("rabbit-5672", out)

    def test_auto_name_collision_and_reserved_name(self):
        discovered = appwiki.discover([container("release", [port(9000)]), container("appwiki", [port(9100)])])
        out = self.by_name(appwiki.merge({"release": {"port": 8000}}, discovered))
        self.assertEqual(out["release"]["port"], 8000)
        self.assertEqual(out["release-9000"]["port"], 9000)
        self.assertIn("appwiki-9100", out)


    def test_running_container_wins_shared_port(self):
        discovered = appwiki.discover([container("new", [port(7000)]),
                                       container("old", [port(7000)], state="exited")])
        out = self.by_name(appwiki.merge({"app": {"port": 7000}}, discovered))
        self.assertEqual(out["app"]["container"], "new")

    def test_suffix_never_overwrites_mapped_name(self):
        mapped = {"foo": {"port": 1}, "foo-5001": {"port": 2}}
        discovered = appwiki.discover([container("foo", [port(5001)])])
        out = self.by_name(appwiki.merge(mapped, discovered))
        self.assertEqual(out["foo-5001"]["port"], 2)
        self.assertEqual(out["foo-5001-2"]["port"], 5001)

    def test_long_multi_port_names_fit_dns_label(self):
        discovered = appwiki.discover([container("x" * 80, [port(8001), port(8002)])])
        for s in appwiki.merge({}, discovered):
            self.assertLessEqual(len(s["name"]), 63)
            self.assertTrue(s["name"].endswith(str(s["port"])))


class ConfigTest(unittest.TestCase):
    def load(self, text):
        with tempfile.NamedTemporaryFile("w", suffix=".toml", delete=False) as f:
            f.write(text)
        self.addCleanup(os.remove, f.name)
        return appwiki.load_config(Path(f.name))

    def test_rejects_bool_and_out_of_range_port(self):
        for bad in ("true", "0", "70000"):
            with self.subTest(bad=bad), self.assertRaises(SystemExit):
                self.load(f"[services.a]\nport = {bad}\n")

    def test_rejects_non_list_ignore_ports(self):
        with self.assertRaises(SystemExit):
            self.load('ignore_ports = "5672"\n')


class RenderTest(unittest.TestCase):
    def test_caddyfile_routes_and_probes(self):
        services = appwiki.merge({"release": {"port": 8000}}, [])
        text = appwiki.render_caddyfile(services)
        self.assertIn("http://release.localhost {\n\treverse_proxy host.containers.internal:8000\n}", text)
        self.assertIn("handle /_probe/release {", text)
        self.assertIn("redir http://appwiki.localhost:8080/?missing={host} 302", text)


if __name__ == "__main__":
    unittest.main()
