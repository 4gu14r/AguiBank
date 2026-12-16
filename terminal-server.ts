import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls, { TLSSocket } from 'node:tls';
import { createConnectionRateLimiter, parsePositiveInteger } from './terminal/policy.mjs';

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
const PTY_PROGRAM = process.env.PTY_PROGRAM || 'script';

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

function shellQuote(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

function assertPtyAvailable(): void {
  const check = spawnSync(PTY_PROGRAM, ['--version'], {
    encoding: 'utf8',
    stdio: 'ignore',
  });
  if (check.error || check.status !== 0) {
    throw new Error(
      `PTY utility "${PTY_PROGRAM}" is unavailable. Install util-linux (Alpine: apk add util-linux; Debian/Ubuntu: apt-get install util-linux).`,
    );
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
assertPtyAvailable();

const cliPath = path.join(PROJECT_ROOT, 'cli', 'finterm.mjs');
if (!fs.existsSync(cliPath)) {
  throw new Error(`FinTerm CLI entry point not found: ${cliPath}`);
}

const allowConnection = createConnectionRateLimiter({
  limit: MAX_CONNECTIONS_PER_IP,
  windowMs: RATE_WINDOW_MS,
});
const activeSessions = new Set<ReturnType<typeof spawn>>();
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

    if (activeSessions.size >= MAX_SESSIONS) {
      socket.end('FinTerm is currently at capacity. Please try again later.\r\n');
      return;
    }

    const sessionHome = fs.mkdtempSync(path.join(os.tmpdir(), 'finterm-session-'));
    fs.chmodSync(sessionHome, 0o700);

    const command = `${shellQuote(process.execPath)} ${shellQuote(cliPath)}`;
    const sessionEnv: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: sessionHome,
      USER: 'finterm',
      LOGNAME: 'finterm',
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      COLUMNS: '100',
      LINES: '32',
      FINTERM_URL: `http://${API_HOST}:${API_PORT}`,
      FINTERM_REMOTE_SESSION: '1',
    };

    const session = spawn(
      PTY_PROGRAM,
      ['-q', '-e', '-f', '-c', command, '/dev/null'],
      {
        cwd: PROJECT_ROOT,
        env: sessionEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );

    activeSessions.add(session);
    activeSockets.add(socket);
    socket.setKeepAlive(true);
    socket.setTimeout(IDLE_TIMEOUT_MS);

    let finalized = false;
    let forceKillTimer: NodeJS.Timeout | undefined;

    const finalize = () => {
      if (finalized) return;
      finalized = true;
      if (forceKillTimer) clearTimeout(forceKillTimer);
      activeSessions.delete(session);
      activeSockets.delete(socket);
      fs.rmSync(sessionHome, { recursive: true, force: true });
    };

    const terminateSession = () => {
      if (session.exitCode !== null || session.signalCode !== null) {
        finalize();
        return;
      }
      session.kill('SIGHUP');
      forceKillTimer = setTimeout(() => {
        if (session.exitCode === null && session.signalCode === null) {
          session.kill('SIGKILL');
        }
      }, 2_000);
      forceKillTimer.unref();
    };

    session.stdout?.on('data', (chunk: Buffer) => {
      if (!socket.destroyed && !socket.write(chunk)) session.stdout?.pause();
    });
    session.stderr?.on('data', (chunk: Buffer) => {
      if (!socket.destroyed && !socket.write(chunk)) session.stderr?.pause();
    });
    socket.on('drain', () => {
      session.stdout?.resume();
      session.stderr?.resume();
    });

    socket.on('data', (chunk) => {
      if (session.stdin && !session.stdin.destroyed && !session.stdin.write(chunk)) {
        socket.pause();
      }
    });
    session.stdin?.on('drain', () => socket.resume());

    socket.on('timeout', () => {
      if (!socket.destroyed) {
        socket.end('\r\nSession closed due to inactivity.\r\n');
      }
      terminateSession();
    });

    socket.on('close', terminateSession);
    socket.on('error', terminateSession);

    session.once('error', () => {
      if (!socket.destroyed) {
        socket.end('\r\nUnable to start the FinTerm terminal session.\r\n');
      }
      finalize();
    });

    session.once('close', () => {
      finalize();
      if (!socket.destroyed) socket.end();
    });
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
