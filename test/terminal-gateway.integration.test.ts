import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import tls, { type TLSSocket } from 'node:tls';
import test from 'node:test';

const ESC = String.fromCharCode(27);
const ANSI_PATTERN = new RegExp(`${ESC}\\[[0-?]*[ -/]*[@-~]`, 'g');

async function reservePort(): Promise<number> {
  const listener = net.createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const address = listener.address();
  if (!address || typeof address === 'string') {
    throw new Error('Could not determine an ephemeral TCP port.');
  }
  const { port } = address;
  await new Promise<void>((resolve, reject) => {
    listener.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

async function waitUntil(
  predicate: () => boolean,
  timeoutMs: number,
  description: string,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await Promise.race([
    exited,
    new Promise((resolve) => setTimeout(resolve, 3_000)),
  ]);
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}

test('TLS gateway routes the interactive TUI and stock OpenSSL command shell', async () => {
  const temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'finterm-gateway-test-'));
  const keyPath = path.join(temporaryDirectory, 'key.pem');
  const certificatePath = path.join(temporaryDirectory, 'cert.pem');
  const keyGeneration = spawnSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certificatePath,
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost',
    ],
    { encoding: 'utf8' },
  );
  assert.equal(
    keyGeneration.status,
    0,
    `OpenSSL certificate generation failed: ${keyGeneration.stderr}`,
  );

  const apiPort = await reservePort();
  let terminalPort = await reservePort();
  while (terminalPort === apiPort) terminalPort = await reservePort();
  const gateway = spawn(process.execPath, ['--import', 'tsx', 'terminal-server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      API_PORT: String(apiPort),
      TERMINAL_HOST: '127.0.0.1',
      TERMINAL_PORT: String(terminalPort),
      TLS_KEY_PATH: keyPath,
      TLS_CERT_PATH: certificatePath,
      MAX_TERMINAL_SESSIONS: '2',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let gatewayLogs = '';
  gateway.stdout?.setEncoding('utf8');
  gateway.stderr?.setEncoding('utf8');
  gateway.stdout?.on('data', (chunk: string) => {
    gatewayLogs += chunk;
  });
  gateway.stderr?.on('data', (chunk: string) => {
    gatewayLogs += chunk;
  });

  let client: TLSSocket | undefined;
  let opensslClient: ChildProcess | undefined;
  let rpcClient: TLSSocket | undefined;
  try {
    await waitUntil(
      () => gatewayLogs.includes('FinTerm terminal gateway listening'),
      15_000,
      'TLS gateway startup',
    );

    client = tls.connect({
      host: '127.0.0.1',
      port: terminalPort,
      servername: 'localhost',
      rejectUnauthorized: false,
    });
    client.setEncoding('utf8');

    let terminalOutput = '';
    let requestedRows = 40;
    let requestedColumns = 120;
    client.on('data', (chunk: string) => {
      terminalOutput += chunk;
    });

    await once(client, 'secureConnect');
    client.write(`${ESC}[8;${requestedRows};${requestedColumns}t`);
    const hasFullWidthBorder = (width: number) =>
      terminalOutput.split(/\r?\n/).some((line) => {
        const visible = line.replace(ANSI_PATTERN, '');
        return visible.startsWith('+-') && visible.endsWith('+') && visible.length === width;
      });

    try {
      await waitUntil(
        () => terminalOutput.includes('Entrar na Sua Conta') && hasFullWidthBorder(120),
        10_000,
        'FinTerm authentication menu at the detected terminal width',
      );
    } catch (error) {
      const printableOutput = terminalOutput
        .replaceAll(ESC, '<ESC>')
        .replace(/[\\x00-\\x1F]/g, '?')
        .slice(-3000);
      throw new Error(`${String(error)}\\nGateway logs:\\n${gatewayLogs.slice(-1500)}\\nTerminal output:\\n${printableOutput}`, { cause: error });
    }

    assert.match(terminalOutput, /FinTerm - Access TLS/);
    assert.match(terminalOutput, /Entrar na Sua Conta/);
    assert.match(terminalOutput, /E-mail:/);
    assert.match(terminalOutput, /Senha:/);
    assert.doesNotMatch(terminalOutput, /Escolha uma opcao/);
    assert.doesNotMatch(terminalOutput, /1\) Login/);
    assert.ok(terminalOutput.includes('\u001b[?1049h'), 'alternate screen should be enabled');

    // F2 switches to registration and back while the client is in raw mode.
    client.write('\u001bOQ');
    await waitUntil(
      () => terminalOutput.includes('Criar Nova Conta'),
      3_000,
      'F2 to switch from login to registration',
    );
    assert.match(
      terminalOutput,
      new RegExp(`${ESC}\\[\\d+;1H${ESC}\\[2K`),
      'subsequent TUI redraws should update changed rows instead of clearing the whole screen',
    );
    client.write('\u001bOQ');
    await waitUntil(
      () => terminalOutput.split('Entrar na Sua Conta').length > 2,
      3_000,
      'F2 to switch back to login',
    );
    assert.equal(
      terminalOutput.split(`${ESC}[2J${ESC}[H`).length - 1,
      1,
      'the TUI should clear the full screen only on its first paint',
    );
    const outputBeforeTyping = terminalOutput.length;
    client.write('j');
    await waitUntil(
      () => /E-mail:\s+j_/.test(terminalOutput.slice(outputBeforeTyping)),
      3_000,
      'login field to redraw after one typed character',
    );
    const oneKeyOutput = terminalOutput.slice(outputBeforeTyping);
    assert.ok(
      oneKeyOutput.length < 500,
      `one keypress should send only a small changed-row update, got ${oneKeyOutput.length} characters`,
    );
    assert.ok(
      !oneKeyOutput.includes(`${ESC}[2J`),
      'typing one character should not clear the entire TUI',
    );
    assert.equal(Buffer.from(terminalOutput, 'utf8').some((byte) => byte > 0x7f), false, 'TUI output should be ASCII-safe');

    requestedRows = 45;
    requestedColumns = 140;
    client.write('\u001b[8;45;140t');
    await waitUntil(
      () => hasFullWidthBorder(140),
      5_000,
      'FinTerm TUI to redraw after a terminal resize',
    );
    client.write('\u001b');
    await waitUntil(
      () => terminalOutput.includes('\u001b[?1049l'),
      5_000,
      'terminal alternate screen restoration',
    );

    client.destroy();
    await new Promise((resolve) => setTimeout(resolve, 100));

    // A stock OpenSSL s_client connection (with no FinTerm-specific preface)
    // must enter the text command shell.
    opensslClient = spawn('openssl', [
      's_client',
      '-connect',
      `127.0.0.1:${terminalPort}`,
      '-servername',
      'localhost',
      '-quiet',
      '-crlf',
      '-CAfile',
      certificatePath,
      '-verify_hostname',
      'localhost',
    ], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let opensslOutput = '';
    const clearScreen = `${ESC}[2J${ESC}[H`;
    opensslClient.stdout?.setEncoding('utf8');
    opensslClient.stderr?.setEncoding('utf8');
    opensslClient.stdout?.on('data', (chunk: string) => {
      opensslOutput += chunk;
    });
    opensslClient.stderr?.on('data', (chunk: string) => {
      opensslOutput += chunk;
    });

    await waitUntil(
      () => opensslOutput.includes('FINTERM | BASIC TLS MODE'),
      5_000,
      'OpenSSL basic-mode welcome prompt',
    );    const bannerIndex = opensslOutput.indexOf('FINTERM | BASIC TLS MODE');
    assert.ok(
      opensslOutput.lastIndexOf(clearScreen, bannerIndex) >= 0,
      'the OpenSSL terminal should be cleared when a session starts',
    );

    const email = `openssl-mode-${Date.now()}@example.test`;
    const registrationStart = opensslOutput.length;
    opensslClient.stdin?.write(`register "OpenSSL Mode Test" ${email} Password123!\r\n`);
    await waitUntil(
      () => opensslOutput.includes('Conta criada e conectado'),
      10_000,
      'OpenSSL registration response',
    );
    const registrationIndex = opensslOutput.indexOf('Conta criada e conectado');
    const registrationClearIndex = opensslOutput.indexOf(clearScreen, registrationStart);
    assert.ok(
      registrationClearIndex >= registrationStart && registrationClearIndex < registrationIndex,
      'OpenSSL should clear the screen immediately after command submission, before the result arrives',
    );

    const dashboardStart = opensslOutput.length;
    opensslClient.stdin?.write('dashboard\r\n');
    await waitUntil(
      () => opensslOutput.includes('RESUMO FINANCEIRO') && opensslOutput.includes('Carteira Principal'),
      10_000,
      'OpenSSL dashboard report',
    );
    const dashboardIndex = opensslOutput.indexOf('RESUMO FINANCEIRO');
    const dashboardClearIndex = opensslOutput.indexOf(clearScreen, dashboardStart);
    assert.ok(
      dashboardClearIndex >= dashboardStart && dashboardClearIndex < dashboardIndex,
      'OpenSSL should clear the screen before returning the dashboard result',
    );

    opensslClient.stdin?.write('help\r\n');
    await waitUntil(
      () => opensslOutput.includes('Comandos OpenSSL') || opensslOutput.includes('register "Nome completo"'),
      5_000,
      'OpenSSL command help',
    );

    opensslClient.stdin?.write('quit\r\n');
    await waitUntil(
      () => opensslClient?.exitCode !== null || opensslClient?.signalCode !== null,
      5_000,
      'OpenSSL shell close command',
    );

    // The updated TUI runs locally and uses TLS only for API calls.
    rpcClient = tls.connect({
      host: '127.0.0.1',
      port: terminalPort,
      servername: 'localhost',
      rejectUnauthorized: false,
    });
    rpcClient.setNoDelay(true);
    await once(rpcClient, 'secureConnect');
    rpcClient.setEncoding('utf8');
    rpcClient.write('FINTERM-RPC/1\n');

    let rpcBuffer = '';
    let rpcSequence = 0;
    const rpcPending = new Map<number, {
      resolve: (response: { id: number; status: number; data: Record<string, unknown> | null }) => void;
      reject: (error: Error) => void;
    }>();
    rpcClient.on('data', (chunk: string) => {
      rpcBuffer += chunk;
      let newline = rpcBuffer.indexOf('\n');
      while (newline >= 0) {
        const line = rpcBuffer.slice(0, newline).replace(/\r$/, '');
        rpcBuffer = rpcBuffer.slice(newline + 1);
        newline = rpcBuffer.indexOf('\n');
        if (!line) continue;

        const response = JSON.parse(line) as {
          id: number;
          status: number;
          data: Record<string, unknown> | null;
        };
        const pending = rpcPending.get(response.id);
        if (!pending) continue;
        rpcPending.delete(response.id);
        pending.resolve(response);
      }
    });

    const rpcRequest = (
      route: string,
      options: { method?: string; token?: string; body?: unknown } = {},
    ) => {
      const id = ++rpcSequence;
      return new Promise<{ id: number; status: number; data: Record<string, unknown> | null }>((resolve, reject) => {
        const timeout = setTimeout(() => {
          rpcPending.delete(id);
          reject(new Error('Timed out waiting for TLS RPC response.'));
        }, 10_000);
        rpcPending.set(id, {
          resolve: (response) => {
            clearTimeout(timeout);
            resolve(response);
          },
          reject,
        });
        rpcClient?.write(JSON.stringify({ id, route, ...options }) + '\n');
      });
    };

    const rpcEmail = 'local-tui-' + Date.now() + '@example.test';
    const rpcRegistration = await rpcRequest('/api/v1/auth/register', {
      method: 'POST',
      body: {
        name: 'Local TUI Test',
        email: rpcEmail,
        password: 'Password123!',
      },
    });
    assert.equal(rpcRegistration.status, 201);
    assert.equal(typeof rpcRegistration.data?.token, 'string');

    const rpcToken = String(rpcRegistration.data?.token);
    const rpcDashboard = await rpcRequest('/api/v1/dashboard', { token: rpcToken });
    assert.equal(rpcDashboard.status, 200);
    assert.ok(Array.isArray(rpcDashboard.data?.accounts));

    const blockedRoute = await rpcRequest('https://example.com/');
    assert.equal(blockedRoute.status, 403);


  } finally {
    client?.destroy();
    rpcClient?.destroy();
    if (opensslClient) await stopChild(opensslClient);
    await stopChild(gateway);
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});
