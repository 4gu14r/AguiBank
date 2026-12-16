#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const args = process.argv.slice(2);
const insecureIndex = args.indexOf('--insecure');
const insecure = insecureIndex >= 0;
if (insecure) args.splice(insecureIndex, 1);

const [host, rawPort] = args;
const port = Number(rawPort);
if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
  process.stderr.write(
    'Usage: node connect.mjs <host> <port> [--insecure]\\n' +
    'Example: node connect.mjs terminal.example.com 13037 --insecure\\n',
  );
  process.exit(2);
}

if (!process.stdin.isTTY || !process.stdout.isTTY || typeof process.stdin.setRawMode !== 'function') {
  process.stderr.write(
    'FinTerm TUI needs an interactive terminal with raw keyboard input and ANSI/VT support.\\n' +
    'Run it directly in CMD, PowerShell, Windows Terminal, or a compatible Unix terminal.\\n' +
    'For restricted consoles, connect with the basic OpenSSL mode instead.\\n',
  );
  process.exit(2);
}

const clientPath = fileURLToPath(new URL('./finterm.mjs', import.meta.url));
const formatPath = path.join(path.dirname(clientPath), 'format.mjs');
if (!existsSync(clientPath) || !existsSync(formatPath)) {
  process.stderr.write(
    'FinTerm local client files are incomplete. Download connect.mjs, finterm.mjs, and format.mjs into the same folder.\\n',
  );
  process.exit(2);
}

const child = spawn(process.execPath, [clientPath], {
  stdio: 'inherit',
  env: {
    ...process.env,
    FINTERM_REMOTE_HOST: host,
    FINTERM_REMOTE_PORT: String(port),
    FINTERM_REMOTE_INSECURE: insecure ? '1' : '0',
  },
});

child.once('error', (error) => {
  process.stderr.write('Unable to start FinTerm: ' + error.message + '\\n');
  process.exitCode = 1;
});

child.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
