import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { ProcessRegistry } from './process-registry.mjs';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD_BYTES = 16 * 1024 * 1024; // 16 MiB

/**
 * Minimal RFC 6455 WebSocket connection wrapper over a raw net.Socket.
 */
class WsConnection extends EventEmitter {
  /**
   * @param {import('node:net').Socket} socket
   * @param {Buffer} [initialHead]
   */
  constructor(socket, initialHead) {
    super();
    this.socket = socket;
    this.closed = false;
    this.buffer = Buffer.alloc(0);
    this.fragmentOpcode = null;
    this.fragments = [];

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('error', (err) => {
      if (!this.closed) {
        this.emit('error', err);
      }
      this._markClosed();
    });
    socket.on('close', () => this._markClosed());
    socket.on('end', () => this._markClosed());

    if (initialHead && initialHead.length > 0) {
      this._onData(initialHead);
    }
  }

  /**
   * @param {number} opcode
   * @param {Buffer} payload
   */
  _writeFrame(opcode, payload) {
    if (this.closed || this.socket.destroyed || !this.socket.writable) {
      return;
    }
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.allocUnsafe(2);
      header[0] = 0x80 | (opcode & 0x0f);
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.allocUnsafe(4);
      header[0] = 0x80 | (opcode & 0x0f);
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[0] = 0x80 | (opcode & 0x0f);
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    this.socket.write(Buffer.concat([header, payload]));
  }

  /**
   * Sends a UTF-8 text frame.
   * @param {string} text
   */
  sendText(text) {
    this._writeFrame(0x1, Buffer.from(text, 'utf8'));
  }

  /**
   * Sends a JSON-serialized text frame.
   * @param {unknown} obj
   */
  sendJson(obj) {
    this.sendText(JSON.stringify(obj));
  }

  /**
   * Sends a close frame and closes the underlying socket.
   * @param {number} [code=1000]
   * @param {string} [reason='']
   */
  close(code = 1000, reason = '') {
    if (this.closed) {
      return;
    }
    const reasonBuf = Buffer.from(reason, 'utf8');
    const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
    payload.writeUInt16BE(code, 0);
    reasonBuf.copy(payload, 2);
    this._writeFrame(0x8, payload);
    this._markClosed();
    this.socket.end();
  }

  _markClosed() {
    if (!this.closed) {
      this.closed = true;
      this.emit('close');
    }
  }

  /**
   * @param {Buffer} chunk
   */
  _onData(chunk) {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < offset + 2) return;
        payloadLen = this.buffer.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLen === 127) {
        if (this.buffer.length < offset + 8) return;
        const bigLen = this.buffer.readBigUInt64BE(offset);
        if (bigLen > BigInt(MAX_PAYLOAD_BYTES)) {
          this.close(1009, 'Message too big');
          return;
        }
        payloadLen = Number(bigLen);
        offset += 8;
      }

      if (payloadLen > MAX_PAYLOAD_BYTES) {
        this.close(1009, 'Message too big');
        return;
      }

      let maskKey = null;
      if (masked) {
        if (this.buffer.length < offset + 4) return;
        maskKey = this.buffer.subarray(offset, offset + 4);
        offset += 4;
      }

      if (this.buffer.length < offset + payloadLen) return;

      const payload = Buffer.from(this.buffer.subarray(offset, offset + payloadLen));
      this.buffer = this.buffer.subarray(offset + payloadLen);

      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      // Control frames (RFC 6455 §5.5)
      if (opcode === 0x8) {
        this.close(1000);
        return;
      }
      if (opcode === 0x9) {
        this._writeFrame(0xA, payload);
        continue;
      }
      if (opcode === 0xA) {
        continue;
      }

      // Data frames (text, binary, continuation)
      if (opcode === 0x1 || opcode === 0x2) {
        this.fragmentOpcode = opcode;
        this.fragments = [payload];
      } else if (opcode === 0x0) {
        if (this.fragmentOpcode === null) {
          this.close(1002, 'Unexpected continuation frame');
          return;
        }
        this.fragments.push(payload);
      } else {
        this.close(1002, 'Unsupported opcode');
        return;
      }

      if (fin) {
        const fullPayload =
          this.fragments.length === 1 ? this.fragments[0] : Buffer.concat(this.fragments);
        const msgOpcode = this.fragmentOpcode;
        this.fragmentOpcode = null;
        this.fragments = [];
        if (msgOpcode === 0x1) {
          this.emit('message', fullPayload.toString('utf8'));
        } else {
          this.emit('message', fullPayload);
        }
      }
    }
  }
}

/**
 * Buffers a readable stream by newline and invokes onLine for each complete line.
 * @param {import('node:stream').Readable} stream
 * @param {(line: string) => void} onLine
 */
function attachLineReader(stream, onLine) {
  let remainder = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    remainder += chunk;
    let newlineIdx;
    while ((newlineIdx = remainder.indexOf('\n')) !== -1) {
      let line = remainder.slice(0, newlineIdx);
      if (line.endsWith('\r')) {
        line = line.slice(0, -1);
      }
      remainder = remainder.slice(newlineIdx + 1);
      onLine(line);
    }
  });
  stream.on('end', () => {
    if (remainder.length > 0) {
      const line = remainder.endsWith('\r') ? remainder.slice(0, -1) : remainder;
      remainder = '';
      onLine(line);
    }
  });
}

function parseArgsString(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function sendHttpJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function rejectUpgrade(socket, statusCode, statusText, message) {
  const body = JSON.stringify({ error: message });
  socket.write(
    `HTTP/1.1 ${statusCode} ${statusText}\r\n` +
      'Content-Type: application/json; charset=utf-8\r\n' +
      `Content-Length: ${Buffer.byteLength(body)}\r\n` +
      'Connection: close\r\n\r\n' +
      body
  );
  socket.destroy();
}

/**
 * Creates the HTTP + WebSocket ACP Bridge server.
 * @param {object} [options]
 * @param {string} [options.workspaceRoot]
 * @param {string} [options.cliBin]
 * @param {string[]} [options.cliArgs]
 * @param {number} [options.terminateGraceMs]
 */
export function createBridgeServer(options = {}) {
  const workspaceRoot = options.workspaceRoot || process.env.WORKSPACE_ROOT || '/workspaces';
  const cliBin = options.cliBin || process.env.AGENT_CLI_BIN || process.env.SANDBOX_CLI_CMD || 'agy';
  const cliArgs =
    options.cliArgs ??
    parseArgsString(process.env.AGENT_CLI_ARGS !== undefined ? process.env.AGENT_CLI_ARGS : 'acp --stdio');
  const terminateGraceMs = options.terminateGraceMs ?? 5000;

  const registry = new ProcessRegistry({ workspaceRoot });

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const method = (req.method || 'GET').toUpperCase();

      if (method === 'GET' && url.pathname === '/health') {
        sendHttpJson(res, 200, {
          status: 'ok',
          activeProcesses: registry.size(),
        });
        return;
      }

      if (method === 'GET' && url.pathname === '/processes') {
        sendHttpJson(res, 200, registry.list());
        return;
      }

      const deleteMatch = url.pathname.match(/^\/processes\/([^/]+)$/);
      if (method === 'DELETE' && deleteMatch) {
        let sessionId;
        try {
          sessionId = decodeURIComponent(deleteMatch[1]);
        } catch {
          sendHttpJson(res, 400, { error: 'Invalid sessionId encoding' });
          return;
        }
        await registry.terminate(sessionId, terminateGraceMs);
        res.writeHead(204);
        res.end();
        return;
      }

      sendHttpJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      sendHttpJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  });

  server.on('upgrade', (req, socket, head) => {
    const upgradeHeader = req.headers.upgrade;
    const wsKey = req.headers['sec-websocket-key'];
    if (
      !upgradeHeader ||
      upgradeHeader.toLowerCase() !== 'websocket' ||
      typeof wsKey !== 'string' ||
      wsKey.length === 0
    ) {
      rejectUpgrade(socket, 400, 'Bad Request', 'Invalid WebSocket upgrade headers');
      return;
    }

    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      rejectUpgrade(socket, 400, 'Bad Request', 'Invalid URL');
      return;
    }

    const match = url.pathname.match(/^\/acp\/([^/]+)$/);
    if (!match) {
      rejectUpgrade(socket, 404, 'Not Found', 'Expected path /acp/:sessionId');
      return;
    }

    let sessionId;
    try {
      sessionId = decodeURIComponent(match[1]);
    } catch {
      rejectUpgrade(socket, 400, 'Bad Request', 'Invalid sessionId encoding');
      return;
    }
    const cwd = url.searchParams.get('cwd');
    const keepAliveOnDisconnect = url.searchParams.get('keepAliveOnDisconnect') === 'true';

    if (!cwd) {
      rejectUpgrade(socket, 400, 'Bad Request', 'Missing required query parameter: cwd');
      return;
    }

    try {
      registry.validateCwd(cwd);
    } catch (err) {
      rejectUpgrade(socket, 400, 'Bad Request', err instanceof Error ? err.message : String(err));
      return;
    }

    if (registry.get(sessionId)) {
      rejectUpgrade(socket, 409, 'Conflict', `Session already active: ${sessionId}`);
      return;
    }

    // Complete RFC 6455 handshake
    const acceptKey = crypto
      .createHash('sha1')
      .update(wsKey + WS_GUID)
      .digest('base64');

    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${acceptKey}\r\n\r\n`
    );

    const ws = new WsConnection(socket, head);

    let entry;
    try {
      entry = registry.spawn(sessionId, {
        cwd,
        bin: cliBin,
        args: cliArgs,
      });
    } catch (err) {
      ws.sendJson({
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
      ws.close(1011, 'Spawn failed');
      return;
    }

    const { proc } = entry;
    ws.sendJson({ type: 'started', pid: entry.pid });

    attachLineReader(proc.stdout, (line) => {
      ws.sendJson({ type: 'stdout', data: line });
    });

    attachLineReader(proc.stderr, (line) => {
      ws.sendJson({ type: 'stderr', data: line });
    });

    proc.on('error', (err) => {
      ws.sendJson({ type: 'error', message: err.message });
    });

    proc.on('close', (code, signal) => {
      ws.sendJson({ type: 'exit', code: code ?? null, signal: signal ?? null });
      ws.close(1000, 'Process exited');
    });

    ws.on('message', (raw) => {
      if (typeof raw !== 'string') {
        ws.sendJson({ type: 'error', message: 'Expected UTF-8 JSON text frame' });
        return;
      }

      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        ws.sendJson({ type: 'error', message: 'Invalid JSON frame' });
        return;
      }

      if (msg.type === 'stdin') {
        if (typeof msg.data !== 'string') {
          ws.sendJson({ type: 'error', message: 'stdin frame requires string data' });
          return;
        }
        if (proc.stdin.writable) {
          proc.stdin.write(msg.data + '\n');
        } else {
          ws.sendJson({ type: 'error', message: 'Process stdin is not writable' });
        }
        return;
      }

      if (msg.type === 'kill') {
        registry.terminate(sessionId, terminateGraceMs).catch(() => {});
        return;
      }

      ws.sendJson({ type: 'error', message: `Unsupported message type: ${msg.type}` });
    });

    ws.on('close', () => {
      if (!keepAliveOnDisconnect && !entry.exited) {
        registry.terminate(sessionId, terminateGraceMs).catch(() => {});
      }
    });
  });

  return { server, registry };
}

// Run standalone when invoked directly
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.env.BRIDGE_PORT || 7070);
  const host = process.env.BRIDGE_HOST || '0.0.0.0';
  const { server, registry } = createBridgeServer();

  server.listen(port, host, () => {
    console.log(`[acp-bridge] listening on http://${host}:${port} (workspaceRoot=${registry.workspaceRoot})`);
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[acp-bridge] received ${signal}, terminating active processes...`);
    await registry.terminateAll(5000);
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
