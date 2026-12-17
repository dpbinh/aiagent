import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createBridgeServer } from './server.mjs';

/**
 * Tiny inline Node.js mock ACP CLI script passed via `node -e`.
 * - Reads NDJSON lines from stdin
 * - For each line, parses JSON and echoes a JSON-RPC result on stdout + a log line on stderr
 * - Supports `{ "cmd": "spawn_child" }` to spawn a child sleep process (tests process-group kill)
 * - Supports `{ "cmd": "exit" }` to exit cleanly with code 0
 */
const MOCK_CLI_SCRIPT = `
const { spawn } = require('node:child_process');
const readline = require('node:readline');
let child = null;
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  try {
    const msg = JSON.parse(line);
    if (msg.cmd === 'spawn_child') {
      child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { childPid: child.pid } }) + '\\n');
      process.stderr.write('spawned child pid=' + child.pid + '\\n');
      return;
    }
    if (msg.cmd === 'exit') {
      process.stderr.write('exiting cleanly\\n');
      process.exit(0);
    }
    process.stderr.write('stderr-log:' + (msg.method || 'unknown') + '\\n');
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { echo: msg.params || null } }) + '\\n');
  } catch (err) {
    process.stderr.write('parse-error:' + err.message + '\\n');
  }
});
`;

function waitForMessage(ws, predicate, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for WS message'));
    }, timeoutMs);

    const onMessage = (event) => {
      const data = JSON.parse(String(event.data));
      if (predicate(data)) {
        cleanup();
        resolve(data);
      }
    };
    const onError = (err) => {
      cleanup();
      reject(err instanceof Error ? err : new Error('WebSocket error'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      ws.removeEventListener('message', onMessage);
      ws.removeEventListener('error', onError);
    };

    ws.addEventListener('message', onMessage);
    ws.addEventListener('error', onError);
  });
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('Sandbox ACP Bridge Server', () => {
  let tmpRoot;
  let sessionDir;
  let server;
  let registry;
  let baseUrl;
  let wsBaseUrl;

  before(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acp-bridge-test-'));
    sessionDir = path.join(tmpRoot, 'session-1');
    fs.mkdirSync(sessionDir, { recursive: true });

    const created = createBridgeServer({
      workspaceRoot: tmpRoot,
      cliBin: process.execPath,
      cliArgs: ['-e', MOCK_CLI_SCRIPT],
      terminateGraceMs: 1000,
    });
    server = created.server;
    registry = created.registry;

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await registry.terminateAll(1000);
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('GET /health returns ok and activeProcesses count', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body, { status: 'ok', activeProcesses: 0 });
  });

  it('rejects WebSocket upgrade when cwd escapes workspaceRoot', async () => {
    const outsidePath = path.resolve(tmpRoot, '..');
    const ws = new WebSocket(`${wsBaseUrl}/acp/escape-test?cwd=${encodeURIComponent(outsidePath)}`);
    const result = await new Promise((resolve) => {
      ws.addEventListener('open', () => resolve('opened'));
      ws.addEventListener('error', () => resolve('error'));
    });
    assert.equal(result, 'error');
    assert.equal(registry.size(), 0);
  });

  it('bridges stdin/stdout NDJSON framing, stderr separation, and large payloads (>126 bytes)', async () => {
    const ws = new WebSocket(`${wsBaseUrl}/acp/sess-echo?cwd=${encodeURIComponent(sessionDir)}`);
    const startedPromise = waitForMessage(ws, (m) => m.type === 'started');
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', () => reject(new Error('WS open failed')));
    });

    const started = await startedPromise;
    assert.equal(started.type, 'started');
    assert.equal(typeof started.pid, 'number');

    // Verify GET /processes lists the active session
    const procsRes = await fetch(`${baseUrl}/processes`);
    assert.equal(procsRes.status, 200);
    const procs = await procsRes.json();
    assert.equal(procs.length, 1);
    assert.equal(procs[0].sessionId, 'sess-echo');
    assert.equal(procs[0].pid, started.pid);

    // Send a >200 byte payload to verify 16-bit RFC 6455 frame length handling
    const largeText = 'x'.repeat(250);
    const stdoutPromise = waitForMessage(ws, (m) => m.type === 'stdout');
    const stderrPromise = waitForMessage(ws, (m) => m.type === 'stderr');

    ws.send(
      JSON.stringify({
        type: 'stdin',
        data: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { payload: largeText } }),
      })
    );

    const [stdoutFrame, stderrFrame] = await Promise.all([stdoutPromise, stderrPromise]);
    assert.equal(stderrFrame.data, 'stderr-log:ping');
    const rpcReply = JSON.parse(stdoutFrame.data);
    assert.equal(rpcReply.id, 1);
    assert.equal(rpcReply.result.echo.payload, largeText);

    // Clean exit via CLI command
    const exitPromise = waitForMessage(ws, (m) => m.type === 'exit');
    ws.send(JSON.stringify({ type: 'stdin', data: JSON.stringify({ cmd: 'exit' }) }));
    const exitFrame = await exitPromise;
    assert.equal(exitFrame.code, 0);
    assert.equal(registry.size(), 0);
  });

  it('DELETE /processes/:sessionId kills the entire process group including child processes', async () => {
    const ws = new WebSocket(`${wsBaseUrl}/acp/sess-pgkill?cwd=${encodeURIComponent(sessionDir)}`);
    const startedPromise = waitForMessage(ws, (m) => m.type === 'started');
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', () => reject(new Error('WS open failed')));
    });
    const started = await startedPromise;

    // Ask mock CLI to spawn a grandchild process
    const spawnReplyPromise = waitForMessage(ws, (m) => m.type === 'stdout');
    ws.send(JSON.stringify({ type: 'stdin', data: JSON.stringify({ id: 2, cmd: 'spawn_child' }) }));
    const spawnReply = await spawnReplyPromise;
    const childPid = JSON.parse(spawnReply.data).result.childPid;
    assert.equal(isPidAlive(started.pid), true);
    assert.equal(isPidAlive(childPid), true);

    const exitPromise = waitForMessage(ws, (m) => m.type === 'exit');
    const delRes = await fetch(`${baseUrl}/processes/sess-pgkill`, { method: 'DELETE' });
    assert.equal(delRes.status, 204);

    await exitPromise;
    // Give the OS a brief moment to reap the grandchild
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(isPidAlive(started.pid), false);
    assert.equal(isPidAlive(childPid), false);
    assert.equal(registry.size(), 0);
  });

  it('returns HTTP 400 on malformed percent-encoded sessionId without crashing', async () => {
    // HTTP DELETE with malformed percent-encoding
    const delRes = await fetch(`${baseUrl}/processes/%E0%A4%A`, { method: 'DELETE' });
    assert.equal(delRes.status, 400);

    // WebSocket upgrade with malformed percent-encoding
    const ws = new WebSocket(`${wsBaseUrl}/acp/%E0%A4%A?cwd=${encodeURIComponent(sessionDir)}`);
    const result = await new Promise((resolve) => {
      ws.addEventListener('open', () => resolve('opened'));
      ws.addEventListener('error', () => resolve('error'));
    });
    assert.equal(result, 'error');

    // Bridge remains healthy
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
  });

  it('handles missing binary spawn failure (ENOENT) without crashing the bridge', async () => {
    const missingBinBridge = createBridgeServer({
      workspaceRoot: tmpRoot,
      cliBin: '/nonexistent-acp-binary-for-test-xyz',
      cliArgs: [],
      terminateGraceMs: 500,
    });
    await new Promise((resolve) => missingBinBridge.server.listen(0, '127.0.0.1', resolve));
    const addr = missingBinBridge.server.address();
    const localBaseUrl = `http://127.0.0.1:${addr.port}`;
    const localWsBaseUrl = `ws://127.0.0.1:${addr.port}`;

    try {
      const ws = new WebSocket(`${localWsBaseUrl}/acp/missing-bin-sess?cwd=${encodeURIComponent(sessionDir)}`);
      const errorFramePromise = waitForMessage(ws, (m) => m.type === 'error');
      const closePromise = new Promise((resolve) => {
        ws.addEventListener('close', (ev) => resolve(ev.code));
      });

      const errorFrame = await errorFramePromise;
      assert.equal(errorFrame.type, 'error');
      assert.match(errorFrame.message, /Failed to spawn process/);

      const closeCode = await closePromise;
      assert.equal(closeCode, 1011);

      // Wait a tick to ensure deferred ENOENT error event does not crash the process
      await new Promise((r) => setTimeout(r, 50));

      const healthRes = await fetch(`${localBaseUrl}/health`);
      assert.equal(healthRes.status, 200);
      assert.equal(missingBinBridge.registry.size(), 0);
    } finally {
      await missingBinBridge.registry.terminateAll(500);
      await new Promise((resolve) => missingBinBridge.server.close(resolve));
    }
  });
});
