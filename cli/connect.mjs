#!/usr/bin/env node
import tls from 'node:tls';

const args = process.argv.slice(2);
const insecureIndex = args.indexOf('--insecure');
const insecure = insecureIndex >= 0;
if (insecure) args.splice(insecureIndex, 1);

const [host, rawPort] = args;
const port = Number(rawPort);
if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
  process.stderr.write([
    'Usage: node connect.mjs <host> <port> [--insecure]',
    'Example: node connect.mjs terminal.example.com 13037 --insecure',
    '',
  ].join(String.fromCharCode(10)));
  process.exit(2);
}

if (!process.stdin.isTTY || !process.stdout.isTTY || typeof process.stdin.setRawMode !== 'function') {
  process.stderr.write([
    'FinTerm TUI needs an interactive terminal with raw keyboard input (TTY).',
    'Run it directly in CMD, PowerShell, Windows Terminal, or a compatible Unix terminal.',
    'Do not pipe or redirect terminal input/output.',
    'For restricted consoles, connect with the basic OpenSSL mode instead.',
    '',
  ].join(String.fromCharCode(10)));
  process.exit(2);
}
const ESC = String.fromCharCode(27);
const socket = tls.connect({
  host,
  port,
  servername: host,
  rejectUnauthorized: !insecure,
  minVersion: 'TLSv1.2',
});

let connected = false;
let closing = false;
let rawModeEnabled = false;

function terminalSizeResponse() {
  const columns = Math.max(20, Math.min(500, process.stdout.columns || 80));
  const rows = Math.max(8, Math.min(200, process.stdout.rows || 24));
  return `${ESC}[8;${rows};${columns}t`;
}

function restoreTerminal() {
  if (closing) return;
  closing = true;
  process.stdout.off('resize', sendTerminalSize);
  process.stdin.off('data', forwardInput);
  if (rawModeEnabled && process.stdin.isTTY) {
    try {
      process.stdin.setRawMode(false);
    } catch {
      // The console may have closed while the session was shutting down.
    }
    rawModeEnabled = false;
    process.stdin.pause();
    process.stdout.write(`${ESC}[?25h`);
  }
}

function sendTerminalSize() {
  if (connected && !socket.destroyed) socket.write(terminalSizeResponse());
}

function forwardInput(data) {
  if (connected && !socket.destroyed) socket.write(data);
}


socket.once('secureConnect', () => {
  connected = true;
  try {
    process.stdin.setRawMode(true);
    rawModeEnabled = true;
  } catch (error) {
    process.stderr.write(
      `\r\nFinTerm could not enable raw keyboard input in this console: ${error.message}\r\n` +
      'Use a VT-compatible terminal (for example, CMD inside Windows Terminal) or the basic OpenSSL mode.\r\n',
    );
    process.exitCode = 2;
    socket.destroy();
    restoreTerminal();
    return;
  }
  process.stdin.resume();
  process.stdin.on('data', forwardInput);
  process.stdout.on('resize', sendTerminalSize);
  process.stdout.write(`${ESC}[?25l`);
  sendTerminalSize();
});

socket.on('data', (chunk) => {
  process.stdout.write(chunk);
});
socket.once('error', (error) => {
  process.stderr.write(`\r\nFinTerm connection error: ${error.message}\r\n`);
  restoreTerminal();
  process.exitCode = 1;
});
socket.once('close', () => {
  restoreTerminal();
});
process.once('SIGTERM', () => {
  socket.end();
  restoreTerminal();
});

