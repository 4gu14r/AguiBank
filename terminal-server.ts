import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls, { TLSSocket } from 'node:tls';
import { createConnectionRateLimiter, parsePositiveInteger } from './terminal/policy.ts';
import { attachOpenSslShell } from './terminal/openssl-shell.ts';
import { attachRpcGateway } from './terminal/rpc-gateway.ts';

const PROJECT_ROOT = process.cwd();
const API_HOST = '127.0.0.1';
const API_PORT = parsePositiveInteger(process.env.API_PORT, 3000, 65535);
const TERMINAL_HOST = process.env.TERMINAL_HOST || '0.0.0.0';
const TERMINAL_PORT = parsePositiveInteger(process.env.TERMINAL_PORT, 8443, 65535);
const MAX_SESSIONS = parsePositiveInteger(process.env.MAX_TERMINAL_SESSIONS, 10, 100);
const MAX_CONNECTIONS_PER_IP = parsePositiveInteger(
  process.env.MAX_CONNECTIONS_PER_IP,
  20,
  1000,
);
const RATE_WINDOW_MS = parsePositiveInteger(
  process.env.CONNECTION_RATE_WINDOW_MS,
  600_000,
);
const IDLE_TIMEOUT_MS = parsePositiveInteger(
  process.env.TERMINAL_IDLE_TIMEOUT_MS,
  1_800_000,
);
const PYTHON_EXECUTABLE = process.env.PYTHON_EXECUTABLE || 'python3';
const PTY_BRIDGE = path.join(PROJECT_ROOT, 'terminal', 'pty_bridge.py');
const ESC = String.fromCharCode(27);
const RPC_PROTOCOL_PREFIX = 'FINTERM-RPC/1\\n';
const SIZE_RESPONSE = new RegExp(`${ESC}\\[8;(\\d{1,3});(\\d{1,3})t`, 'g');
const SIZE_RESPONSE_COMPLETE = new RegExp(`${ESC}\\[8;\\d{1,3};\\d{1,3}t`);

function requiredFile(envName: string, defaultPath: string): Buffer {
  const filePath = path.resolve(PROJECT_ROOT, process.env[envName] || defaultPath);
  try {
    return fs.readFileSync(filePath);
  } catch {
    throw new Error(
      `TLS file not found: ${filePath}. Run "npm run tls:generate" to create a local certificate.`,
    );
  }
}

function assertPythonAvailable(): void {
  const check = spawnSync(PYTHON_EXECUTABLE, ['--version'], {
    encoding: 'utf8',
    stdio: 'ignore',
  });
  if (check.error || check.status !== 0) {
    throw new Error(
      `Python 3 is required for the resizable terminal bridge. Install it (Alpine: apk add python3; Debian/Ubuntu: apt-get install python3).`,
    );
  }
  if (!fs.existsSync(PTY_BRIDGE)) {
    throw new Error(`PTY bridge not found: ${PTY_BRIDGE}`);
  }
}

process.env.FINTERM_TERMINAL_ONLY = '1';
process.env.API_HOST = API_HOST;
process.env.API_PORT = String(API_PORT);
process.env.PORT = String(API_PORT);

const apiModule = await import('./server.ts');
await apiModule.serverReady;

const tlsKey = requiredFile('TLS_KEY_PATH', 'certs/key.pem');
const tlsCert = requiredFile('TLS_CERT_PATH', 'certs/cert.pem');
assertPythonAvailable();

const cliPath = path.join(PROJECT_ROOT, 'cli', 'finterm.mjs');
if (!fs.existsSync(cliPath)) {
  throw new Error(`FinTerm CLI entry point not found: ${cliPath}`);
}

const allowConnection = createConnectionRateLimiter({
  limit: MAX_CONNECTIONS_PER_IP,
  windowMs: RATE_WINDOW_MS,
});
const activeSessions = new Set<ChildProcessWithoutNullStreams>();
const activeSockets = new Set<TLSSocket>();

const terminalServer = tls.createServer(
  {
    key: tlsKey,
    cert: tlsCert,
    minVersion: 'TLSv1.2',
    handshakeTimeout: 10_000,
  },
  (socket) => {
    const remoteAddress = socket.remoteAddress || 'unknown';

    if (!allowConnection(remoteAddress)) {
      socket.end('Too many connections. Please try again later.\r\n');
      return;
    }

    if (activeSockets.size >= MAX_SESSIONS) {
      socket.end('FinTerm is currently at capacity. Please try again later.\r\n');
      return;
    }

    const sessionHome = fs.mkdtempSync(path.join(os.tmpdir(), 'finterm-session-'));
    fs.chmodSync(sessionHome, 0o700);

    let bridge: ChildProcessWithoutNullStreams | undefined;
    let bridgeOutput = '';
    let pendingClientInput = '';
    let bufferedClientInput = '';
    let columns = 80;
    let rows = 24;
    let finalized = false;
    let sizeNegotiated = false;
    let mode: 'negotiating' | 'text' | 'interactive' | 'rpc' = 'negotiating';
    let negotiationBuffer = '';

    activeSockets.add(socket);
    socket.setNoDelay(true);
    socket.setKeepAlive(true);
    socket.setTimeout(IDLE_TIMEOUT_MS);

    const sendBridgeMessage = (message: Record<string, unknown>) => {
      if (!bridge || bridge.stdin.destroyed) return;
      bridge.stdin.write(`${JSON.stringify(message)}\n`);
    };

    const deliverClientInput = (data: string) => {
      if (!data) return;
      if (bridge) {
        sendBridgeMessage({
          type: 'input',
          data: Buffer.from(data, 'latin1').toString('base64'),
        });
      } else {
        bufferedClientInput += data;
        if (bufferedClientInput.length > 65_536) {
          socket.destroy(new Error('Initial terminal input exceeded the session limit.'));
        }
      }
    };

    const startBridge = () => {
      if (bridge || finalized || socket.destroyed || mode === 'text') return;
      mode = 'interactive';
      clearTimeout(startTimer);

      const sessionEnv: NodeJS.ProcessEnv = {
        ...process.env,
        HOME: sessionHome,
        USER: 'finterm',
        LOGNAME: 'finterm',
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        COLUMNS: String(columns),
        LINES: String(rows),
        FINTERM_COLUMNS: String(columns),
        FINTERM_ROWS: String(rows),
        FINTERM_URL: `http://${API_HOST}:${API_PORT}`,
        FINTERM_REMOTE_SESSION: '1',
        FINTERM_SIZE_QUERY: sizeNegotiated ? '1' : '0',
      };

      bridge = spawn(PYTHON_EXECUTABLE, ['-u', PTY_BRIDGE, process.execPath, cliPath, PROJECT_ROOT], {
        cwd: PROJECT_ROOT,
        env: sessionEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      activeSessions.add(bridge);

      bridge.stdout.setEncoding('utf8');
      bridge.stdout.on('data', (chunk: string) => {
        bridgeOutput += chunk;
        let newline = bridgeOutput.indexOf('\n');
        while (newline >= 0) {
          const line = bridgeOutput.slice(0, newline);
          bridgeOutput = bridgeOutput.slice(newline + 1);
          newline = bridgeOutput.indexOf('\n');
          if (!line) continue;

          try {
            const message = JSON.parse(line) as { type?: string; data?: string };
            if (message.type === 'output' && message.data && !socket.destroyed) {
              const output = Buffer.from(message.data, 'base64');
              if (!socket.write(output)) bridge?.stdout.pause();
            } else if (message.type === 'exit' && !socket.destroyed) {
              socket.end();
            }
          } catch {
            // Ignore malformed bridge frames; never forward control data to the client.
          }
        }
      });

      socket.on('drain', () => bridge?.stdout.resume());
      bridge.stderr.resume();
      bridge.stderr.on('data', () => {
        // Do not log session data. PTY application output is carried on bridge.stdout.
      });

      bridge.stdin.on('error', () => {
        // The bridge may close its control channel while the TLS socket is disconnecting.
      });
      bridge.once('error', () => {
        if (!socket.destroyed) {
          socket.end('\r\nUnable to start the FinTerm terminal session.\r\n');
        }
        finalize();
      });
      bridge.once('close', () => {
        if (!socket.destroyed) socket.end();
        finalize();
      });

      if (bufferedClientInput) {
        const initialInput = bufferedClientInput;
        bufferedClientInput = '';
        deliverClientInput(initialInput);
      }
    };

    const finalize = () => {
      if (finalized) return;
      finalized = true;
      clearTimeout(startTimer);
      activeSockets.delete(socket);
      if (bridge) {
        activeSessions.delete(bridge);
        if (!bridge.killed && bridge.exitCode === null) {
          sendBridgeMessage({ type: 'close' });
          bridge.kill('SIGTERM');
        }
      }
      fs.rmSync(sessionHome, { recursive: true, force: true });
    };

    const processClientData = (chunk: Buffer) => {
      pendingClientInput += chunk.toString('latin1');
      if (pendingClientInput.length > 65_536) {
        socket.destroy(new Error('Terminal input exceeded the session limit.'));
        return;
      }

      let input = '';
      let cursor = 0;
      let foundSize = false;
      SIZE_RESPONSE.lastIndex = 0;

      for (const match of pendingClientInput.matchAll(SIZE_RESPONSE)) {
        const matchIndex = match.index ?? 0;
        input += pendingClientInput.slice(cursor, matchIndex);
        cursor = matchIndex + match[0].length;
        foundSize = true;

        const reportedRows = Number(match[1]);
        const reportedColumns = Number(match[2]);
        if (
          Number.isInteger(reportedRows) &&
          Number.isInteger(reportedColumns) &&
          reportedRows >= 8 &&
          reportedRows <= 200 &&
          reportedColumns >= 20 &&
          reportedColumns <= 500
        ) {
          rows = reportedRows;
          columns = reportedColumns;
          sizeNegotiated = true;
          if (bridge) {
            sendBridgeMessage({ type: 'resize', rows, cols: columns });
          }
        }
      }
      input += pendingClientInput.slice(cursor);

      const partialResponse = input.lastIndexOf(`${ESC}[8;`);
      if (
        partialResponse >= 0 &&
        !SIZE_RESPONSE_COMPLETE.test(input.slice(partialResponse))
      ) {
        deliverClientInput(input.slice(0, partialResponse));
        pendingClientInput = input.slice(partialResponse);
      } else {
        deliverClientInput(input);
        pendingClientInput = '';
      }

      if (foundSize && !bridge) startBridge();
    };

    const startTextMode = (initialInput = '') => {
      if (mode !== 'negotiating' || finalized || socket.destroyed) return;
      mode = 'text';
      clearTimeout(startTimer);
      socket.off('data', onClientData);
      attachOpenSslShell(socket, `http://${API_HOST}:${API_PORT}`);
      if (initialInput) {
        socket.emit('data', Buffer.from(initialInput, 'latin1'));
      }
    };

    const onClientData = (chunk: Buffer) => {
      if (mode === 'text') return;
      if (mode === 'interactive') {
        processClientData(chunk);
        return;
      }

      negotiationBuffer += chunk.toString('latin1');

      // The local TUI talks to the same TLS gateway using a small JSON RPC
      // protocol. Rendering and keyboard handling stay on the user's machine.
      if (negotiationBuffer.startsWith(RPC_PROTOCOL_PREFIX)) {
        mode = 'rpc';
        clearTimeout(startTimer);
        socket.off('data', onClientData);
        const initialRpcData = negotiationBuffer.slice(RPC_PROTOCOL_PREFIX.length);
        negotiationBuffer = '';
        attachRpcGateway(socket, `http://${API_HOST}:${API_PORT}`);
        if (initialRpcData) socket.emit('data', Buffer.from(initialRpcData, 'utf8'));
        return;
      }
      if (RPC_PROTOCOL_PREFIX.startsWith(negotiationBuffer)) return;

      SIZE_RESPONSE.lastIndex = 0;
      if (SIZE_RESPONSE.test(negotiationBuffer)) {
        mode = 'interactive';
        clearTimeout(startTimer);
        const initialInput = Buffer.from(negotiationBuffer, 'latin1');
        negotiationBuffer = '';
        processClientData(initialInput);
        return;
      }

      const sizeResponsePrefix = `${ESC}[8;`;
      const partialPrefixAtEnd = Array.from(
        { length: sizeResponsePrefix.length - 1 },
        (_, index) => sizeResponsePrefix.slice(0, index + 1),
      ).some((prefix) => negotiationBuffer.endsWith(prefix));
      const sizeResponseStart = negotiationBuffer.lastIndexOf(sizeResponsePrefix);
      const incompleteSizeResponse =
        sizeResponseStart >= 0 &&
        !SIZE_RESPONSE_COMPLETE.test(negotiationBuffer.slice(sizeResponseStart));

      if (!partialPrefixAtEnd && !incompleteSizeResponse) {
        const initialInput = negotiationBuffer;
        negotiationBuffer = '';
        startTextMode(initialInput);
      }
    };

    socket.on('data', onClientData);

    socket.on('timeout', () => {
      if (!socket.destroyed) {
        socket.end('\r\nSession closed due to inactivity.\r\n');
      }
      finalize();
    });

    socket.on('close', finalize);
    socket.on('error', finalize);

    // The native interactive client sends its size immediately after TLS connects.
    // Plain OpenSSL clients do not, so they fall through to the line-oriented shell.
    const startTimer = setTimeout(() => startTextMode(), 750);
    startTimer.unref();
  },
);

terminalServer.on('tlsClientError', (error) => {
  // Do not log client input or credentials.
  console.warn(`Rejected TLS handshake: ${error.message}`);
});

terminalServer.on('error', (error) => {
  console.error('FinTerm TLS gateway error:', error);
  process.exitCode = 1;
});

await new Promise<void>((resolve, reject) => {
  terminalServer.listen(TERMINAL_PORT, TERMINAL_HOST, () => {
    console.log(
      `FinTerm terminal gateway listening on ${TERMINAL_HOST}:${TERMINAL_PORT}`,
    );
    console.log(`FinTerm API available internally at http://${API_HOST}:${API_PORT}`);
    resolve();
  });
  terminalServer.once('error', reject);
});

function shutdown(): void {
  console.log('Shutting down FinTerm terminal gateway...');
  for (const socket of activeSockets) {
    if (!socket.destroyed) socket.end('\r\nFinTerm server is shutting down.\r\n');
  }
  for (const session of activeSessions) {
    if (session.exitCode === null && session.signalCode === null) {
      session.kill('SIGTERM');
    }
  }
  terminalServer.close();
  apiModule.apiServer?.close();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
