#!/usr/bin/env node
/**
 * Live ACP Protocol Spike against `agy acp --stdio`.
 * Verifies JSON-RPC 2.0 `initialize`, `session/new`, and `session/prompt`
 * capabilities and notification shapes before implementing the Java ACP adapter.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const agyBin = process.env.AGENT_CLI_BIN || 'agy';
const spikeCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-acp-spike-'));

console.log(`[spike] spawning: ${agyBin} acp --stdio (cwd=${spikeCwd})`);

const proc = spawn(agyBin, ['acp', '--stdio'], {
  cwd: spikeCwd,
  stdio: ['pipe', 'pipe', 'pipe'],
});

const pending = new Map();
const notifications = [];
const stderrLines = [];
let nextId = 1;

function sendRequest(method, params) {
  const id = nextId++;
  const payload = { jsonrpc: '2.0', id, method, params };
  console.log(`\n--> [req ${id}] ${method}`);
  proc.stdin.write(JSON.stringify(payload) + '\n');
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timeout waiting for response to ${method} (id=${id})`));
    }, 30000);
    pending.set(id, { resolve, reject, timer, method });
  });
}

function sendResponse(id, result) {
  const payload = { jsonrpc: '2.0', id, result };
  console.log(`\n--> [resp ${id}] ${JSON.stringify(result)}`);
  proc.stdin.write(JSON.stringify(payload) + '\n');
}

const rlOut = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity });
rlOut.on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    console.log(`<-- [stdout non-json] ${line}`);
    return;
  }

  // Response to our request
  if (msg.id !== undefined && msg.method === undefined && pending.has(msg.id)) {
    const entry = pending.get(msg.id);
    pending.delete(msg.id);
    clearTimeout(entry.timer);
    if (msg.error) {
      entry.reject(new Error(`${entry.method} error: ${JSON.stringify(msg.error)}`));
    } else {
      entry.resolve(msg.result);
    }
    return;
  }

  // Server-initiated request (e.g., session/request_permission)
  if (msg.id !== undefined && msg.method !== undefined) {
    console.log(`<-- [server-req ${msg.id}] ${msg.method}: ${JSON.stringify(msg.params)}`);
    notifications.push({ kind: 'server_request', method: msg.method, params: msg.params });
    // Auto-reject/cancel any permission request during spike so no side effects occur
    if (msg.method === 'session/request_permission') {
      const options = msg.params?.options || [];
      const rejectOpt = options.find((o) => o.kind?.includes('reject')) || options[0];
      sendResponse(msg.id, {
        outcome: rejectOpt ? { outcome: 'selected', optionId: rejectOpt.optionId } : { outcome: 'cancelled' },
      });
    }
    return;
  }

  // Server notification
  if (msg.method) {
    const summary = JSON.stringify(msg.params);
    console.log(`<-- [notif] ${msg.method}: ${summary.length > 300 ? summary.slice(0, 300) + '...' : summary}`);
    notifications.push({ kind: 'notification', method: msg.method, params: msg.params });
  }
});

const rlErr = readline.createInterface({ input: proc.stderr, crlfDelay: Infinity });
rlErr.on('line', (line) => {
  stderrLines.push(line);
  console.error(`[stderr] ${line}`);
});

async function main() {
  try {
    const initResult = await sendRequest('initialize', {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
      },
      clientInfo: {
        name: 'agent-workspace-spike',
        version: '0.1.0',
      },
    });
    console.log('\n=== initialize result ===');
    console.log(JSON.stringify(initResult, null, 2));

    const newSessionResult = await sendRequest('session/new', {
      cwd: spikeCwd,
      mcpServers: [],
    });
    console.log('\n=== session/new result ===');
    console.log(JSON.stringify(newSessionResult, null, 2));

    const sessionId = newSessionResult.sessionId;
    if (sessionId) {
      try {
        const promptResult = await sendRequest('session/prompt', {
          sessionId,
          prompt: [
            {
              type: 'text',
              text: 'Reply with only the single word PONG and do not run any tools or modify any files.',
            },
          ],
        });
        console.log('\n=== session/prompt result ===');
        console.log(JSON.stringify(promptResult, null, 2));
      } catch (err) {
        console.log(`\n=== session/prompt failed/skipped ===\n${err.message}`);
      }
    }

    const notifMethods = [...new Set(notifications.map((n) => n.method))];
    const updateTypes = [
      ...new Set(
        notifications
          .filter((n) => n.method === 'session/update')
          .map((n) => n.params?.update?.sessionUpdate || n.params?.update?.type || Object.keys(n.params || {}).join(','))
      ),
    ];

    console.log('\n=== observed notification summary ===');
    console.log(JSON.stringify({ totalNotifications: notifications.length, notifMethods, updateTypes, stderrCount: stderrLines.length }, null, 2));
  } finally {
    proc.kill('SIGTERM');
    fs.rmSync(spikeCwd, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[spike] fatal:', err);
  proc.kill('SIGTERM');
  fs.rmSync(spikeCwd, { recursive: true, force: true });
  process.exit(1);
});
