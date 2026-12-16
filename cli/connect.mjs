#!/usr/bin/env node
import tls from 'node:tls';

const args = process.argv.slice(2);
const insecureIndex = args.indexOf('--insecure');
const insecure = insecureIndex >= 0;
if (insecure) args.splice(insecureIndex, 1);
const simpleIndex = args.indexOf('--simple');
const simple = simpleIndex >= 0;
if (simple) args.splice(simpleIndex, 1);

const [host, rawPort, ...commandArgs] = args;
const port = Number(rawPort);
if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
  process.stderr.write([
    'Usage: node connect.mjs <host> <port> [--insecure] [--simple <command> ...]',
    'Interactive: node connect.mjs terminal.example.com 13037 --insecure',
    'Simple: node connect.mjs terminal.example.com 13037 --insecure --simple dashboard',
    '',
  ].join(String.fromCharCode(10)));
  process.exit(2);
}

if (!simple && (!process.stdin.isTTY || !process.stdout.isTTY || typeof process.stdin.setRawMode !== 'function')) {
  process.stderr.write('FinTerm requires an interactive terminal (TTY).\n');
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
let simpleStarted = false;
let carry = '';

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
  if (!simple && process.stdin.isTTY) {
    process.stdin.setRawMode(false);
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

function forwardServerOutput(chunk) {
  // The gateway asks for the current terminal dimensions with CSI 18 t.
  // Consume that query locally and return the actual Windows Terminal size.
  let input = carry + chunk.toString('latin1');
  carry = '';
  const query = `${ESC}[18t`;
  let index = input.indexOf(query);

  while (index >= 0) {
    if (index > 0) process.stdout.write(Buffer.from(input.slice(0, index), 'latin1'));
    socket.write(terminalSizeResponse());
    input = input.slice(index + query.length);
    index = input.indexOf(query);
  }

  const maxPartial = Math.min(query.length - 1, input.length);
  let keep = 0;
  for (let length = maxPartial; length > 0; length -= 1) {
    if (query.startsWith(input.slice(-length))) {
      keep = length;
      break;
    }
  }

  if (keep > 0) {
    carry = input.slice(-keep);
    input = input.slice(0, -keep);
  }
  if (input) process.stdout.write(Buffer.from(input, 'latin1'));
}

socket.once('secureConnect', () => {
  connected = true;
  if (simple) {
    simpleStarted = true;
    import('./simple.mjs').then(({ runSimpleClient }) =>
      runSimpleClient(socket, commandArgs).finally(() => socket.end()),
    ).catch((error) => {
      process.stderr.write(`\\r\\nFinTerm simple mode error: ${error.message}\\r\\n`);
      process.exitCode = 1;
      socket.end();
    });
    return;
  }
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on('data', forwardInput);
  process.stdout.on('resize', sendTerminalSize);
  process.stdout.write(`${ESC}[?25l`);
  sendTerminalSize();
});

socket.on('data', (chunk) => {
  if (!simpleStarted) forwardServerOutput(chunk);
});
socket.once('error', (error) => {
  process.stderr.write(`\r\nFinTerm connection error: ${error.message}\r\n`);
  restoreTerminal();
  process.exitCode = 1;
});
socket.once('close', () => {
  if (carry) process.stdout.write(Buffer.from(carry, 'latin1'));
  restoreTerminal();
});
process.once('SIGTERM', () => {
  socket.end();
  restoreTerminal();
});

