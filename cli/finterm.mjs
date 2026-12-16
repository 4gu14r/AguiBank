#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import tls from 'node:tls';
import { formatBRL, renderAccounts, renderBudgets, renderDashboard, renderError, renderHelp, renderSuccess, renderTransactions } from './format.mjs';

const BASE_URL = (process.env.FINTERM_URL || '__DEFAULT_SERVER_URL__').replace(/\/+$/, '');
const SESSION_FILE = path.join(os.homedir(), '.finterm-session.json');
const REMOTE_HOST = process.env.FINTERM_REMOTE_HOST || '';
const REMOTE_PORT = Number(process.env.FINTERM_REMOTE_PORT || 0);
const REMOTE_INSECURE = process.env.FINTERM_REMOTE_INSECURE === '1';
let rpcSocket = null;
let rpcBuffer = '';
let rpcSequence = 0;
const rpcPending = new Map();

function rejectPendingRpcRequests(error) {
  for (const pending of rpcPending.values()) pending.reject(error);
  rpcPending.clear();
}

function handleRpcData(chunk) {
  rpcBuffer += chunk.toString('utf8');
  if (Buffer.byteLength(rpcBuffer, 'utf8') > 64 * 1024) {
    rejectPendingRpcRequests(new Error('The remote gateway returned an oversized response.'));
    rpcSocket?.destroy();
    return;
  }

  let newline = rpcBuffer.indexOf('\n');
  while (newline >= 0) {
    const line = rpcBuffer.slice(0, newline).replace(/\r$/, '');
    rpcBuffer = rpcBuffer.slice(newline + 1);
    newline = rpcBuffer.indexOf('\n');
    if (!line) continue;

    let response;
    try {
      response = JSON.parse(line);
    } catch {
      continue;
    }

    const pending = rpcPending.get(response.id);
    if (!pending) continue;
    rpcPending.delete(response.id);

    const status = Number(response.status || 0);
    if (status < 200 || status >= 300) {
      const message = response.data?.error || response.error || ('HTTP ' + (status || 'unknown'));
      pending.reject(new Error(message));
    } else {
      pending.resolve(response.data ?? null);
    }
  }
}

async function connectRemoteApi() {
  if (!REMOTE_HOST) return;
  if (!Number.isInteger(REMOTE_PORT) || REMOTE_PORT < 1 || REMOTE_PORT > 65535) {
    throw new Error('Informe um hostname e uma porta válidos para o servidor FinTerm.');
  }

  const socket = tls.connect({
    host: REMOTE_HOST,
    port: REMOTE_PORT,
    servername: REMOTE_HOST,
    rejectUnauthorized: !REMOTE_INSECURE,
    minVersion: 'TLSv1.2',
  });
  rpcSocket = socket;
  socket.setNoDelay(true);
  socket.on('data', handleRpcData);
  socket.on('error', (error) => rejectPendingRpcRequests(error));
  socket.once('close', () => {
    rejectPendingRpcRequests(new Error('A conexão com o servidor FinTerm foi encerrada.'));
  });

  await new Promise((resolve, reject) => {
    socket.once('secureConnect', () => {
      socket.write('FINTERM-RPC/1\n');
      resolve();
    });
    socket.once('error', reject);
  });
}

function rpcApiRequest(route, { method = 'GET', body, token } = {}) {
  if (!rpcSocket || rpcSocket.destroyed) {
    return Promise.reject(new Error('A conexão com o servidor FinTerm não está disponível.'));
  }

  const id = ++rpcSequence;
  return new Promise((resolve, reject) => {
    rpcPending.set(id, { resolve, reject });
    const frame = JSON.stringify({ id, route, method, body, token }) + '\n';
    if (!rpcSocket.write(frame)) {
      rpcSocket.once('error', (error) => {
        const pending = rpcPending.get(id);
        if (pending) {
          rpcPending.delete(id);
          pending.reject(error);
        }
      });
    }
  });
}


const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  white: '\x1b[37m',
  bgCyan: '\x1b[46m\x1b[30m',
  clear: '\x1b[2J\x1b[H',
  hideCursor: '\x1b[?25l',
  showCursor: '\x1b[?25h',
  enterAltScreen: '\x1b[?1049h',
  exitAltScreen: '\x1b[?1049l',
};

function brl(value) { return formatBRL(value); }

function loadSavedSession() {
  try {
    if (fs.existsSync(SESSION_FILE)) {
      return JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
    }
  } catch {
    // ignore
  }
  return null;
}

function saveSession(session) {
  try {
    fs.writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2), { mode: 0o600 });
  } catch {
    // ignore
  }
}

async function apiRequest(route, { method = 'GET', body, token } = {}) {
  if (rpcSocket) return rpcApiRequest(route, { method, body, token });

  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE_URL + route, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || ('HTTP ' + res.status));
  }
  return data;
}

function terminalAscii(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\x20-\x7E]/g, '?');
}

function stripAnsi(value) {
  return String(value).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
}

function clipAnsi(value, maxWidth) {
  const input = String(value ?? '');
  let output = '';
  let visible = 0;
  let index = 0;

  while (index < input.length && visible < maxWidth) {
    if (input.charCodeAt(index) === 0x1b) {
      const match = input.slice(index).match(/^\x1b\[[0-?]*[ -/]*[@-~]/);
      if (match) {
        output += match[0];
        index += match[0].length;
        continue;
      }
    }

    const character = terminalAscii(input[index]);
    if (visible + character.length > maxWidth) break;
    output += character;
    visible += character.length;
    index += 1;
  }

  if (index < input.length && /\x1b\[[0-9;]*m/.test(input)) {
    output += ANSI.reset;
  }
  return output;
}

function padRight(str, len) {
  const safe = terminalAscii(str);
  if (safe.length >= len) return safe.slice(0, Math.max(0, len - 1)) + (len > 1 ? '.' : '');
  return safe + ' '.repeat(len - safe.length);
}

function padLeft(str, len) {
  const safe = terminalAscii(str);
  if (safe.length >= len) return safe.slice(-len);
  return ' '.repeat(len - safe.length) + safe;
}

function box(title, lines, width, borderColor = ANSI.cyan) {
  const totalWidth = Math.max(20, width);
  const innerWidth = totalWidth - 2;
  const contentWidth = innerWidth - 2;
  const titleText = clipAnsi(` ${terminalAscii(title)} `, Math.max(1, innerWidth - 3));
  const titleVisible = stripAnsi(titleText).length;
  const top = `${borderColor}+-${ANSI.bold}${titleText}${ANSI.reset}${borderColor}${'-'.repeat(Math.max(0, innerWidth - 1 - titleVisible))}+${ANSI.reset}`;
  const bottom = `${borderColor}+${'-'.repeat(innerWidth)}+${ANSI.reset}`;
  const body = lines.map((line) => {
    const clipped = clipAnsi(line, contentWidth);
    const visibleLength = stripAnsi(clipped).length;
    const spaces = Math.max(0, contentWidth - visibleLength);
    return `${borderColor}|${ANSI.reset} ${clipped}${' '.repeat(spaces)} ${borderColor}|${ANSI.reset}`;
  });
  return [top, ...body, bottom].join('\n');
}

function joinPanels(panels, widths, gap = 2) {
  const blocks = panels.map((panel) => panel.split('\n'));
  const height = Math.max(...blocks.map((block) => block.length));
  const gapText = ' '.repeat(gap);
  const lines = [];

  for (let row = 0; row < height; row += 1) {
    const parts = blocks.map((block, index) => {
      const line = block[row] || '';
      const visible = stripAnsi(line).length;
      return line + ' '.repeat(Math.max(0, widths[index] - visible));
    });
    lines.push(parts.join(gapText));
  }

  return lines.join('\n');
}

let previousScreen = null;
let previousScreenWidth = 0;
let previousScreenHeight = 0;

function writeScreen(output, width, height, center = false) {
  const screenWidth = Math.max(20, width);
  const screenHeight = Math.max(8, height);
  const allLines = output.join('\n').split('\n');
  if (allLines[0] === ANSI.clear) allLines.shift();

  let lines = allLines.map((line) => clipAnsi(line, screenWidth));

  if (center) {
    if (lines.length > screenHeight) lines = lines.slice(0, screenHeight);
    const verticalSpace = Math.max(0, screenHeight - lines.length);
    const topSpace = Math.floor(verticalSpace / 2);
    lines = [
      ...Array(topSpace).fill(''),
      ...lines,
      ...Array(verticalSpace - topSpace).fill(''),
    ];
  } else {
    const footer = lines.slice(-2);
    const body = lines.slice(0, -2).slice(0, Math.max(0, screenHeight - footer.length));
    const fill = Math.max(0, screenHeight - body.length - footer.length);
    lines = [...body, ...Array(fill).fill(''), ...footer];
  }

  const frame = lines.slice(0, screenHeight);
  const fullRedraw =
    previousScreen === null ||
    previousScreenWidth !== screenWidth ||
    previousScreenHeight !== screenHeight;

  if (fullRedraw) {
    process.stdout.write(ANSI.clear + frame.join('\n'));
  } else {
    const updates = [];
    for (let row = 0; row < screenHeight; row += 1) {
      if (frame[row] === previousScreen[row]) continue;
      updates.push(`\x1b[${row + 1};1H\x1b[2K${frame[row]}`);
    }
    if (updates.length > 0) process.stdout.write(updates.join(''));
  }

  previousScreen = frame;
  previousScreenWidth = screenWidth;
  previousScreenHeight = screenHeight;
}
// --- One-shot CLI mode ---
async function runCliArgs(args) {
  const cmd = args[0];
  const saved = loadSavedSession();

  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(renderHelp());
    return;
  }
  if (cmd === 'logout') {
    try { fs.rmSync(SESSION_FILE, { force: true }); } catch { /* already logged out */ }
    console.log(renderSuccess('Sessao local encerrada.'));
    return;
  }

  if (cmd === 'register') {
    const [, name, email, password] = args;
    const res = await apiRequest('/api/v1/auth/register', {
      method: 'POST',
      body: { name, email, password },
    });
    saveSession(res);
    console.log(renderSuccess(`Cadastro realizado: ${res.name} (${res.email})`));
    return;
  }

  if (cmd === 'login') {
    const [, email, password] = args;
    const res = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    saveSession(res);
    console.log(renderSuccess(`Conectado como ${res.name} (${res.email})`));
    return;
  }

  if (!saved?.token) {
    console.error(renderError('Nao autenticado. Execute: node finterm.mjs login <email> <senha>'));
    process.exit(1);
  }

  if (cmd === 'dashboard' || cmd === 'summary') {
    const dashboard = await apiRequest('/api/v1/dashboard', { token: saved.token });
    console.log(renderDashboard(dashboard, saved.name));
    return;
  }

  if (cmd === 'accounts' || cmd === 'transactions' || cmd === 'budgets') {
    const dashboard = await apiRequest('/api/v1/dashboard', { token: saved.token });
    if (cmd === 'accounts') console.log(renderAccounts(dashboard.accounts));
    if (cmd === 'transactions') {
      const limit = Math.max(1, Math.min(50, Number(args[1] || 20)));
      console.log(renderTransactions(dashboard.recentTransactions.slice(0, limit)));
    }
    if (cmd === 'budgets') console.log(renderBudgets(dashboard));
    return;
  }

  if (cmd === 'account-add') {
    const [, name, type = 'CORRENTE', initialBalance = '0'] = args;
    const acc = await apiRequest('/api/v1/accounts', {
      method: 'POST',
      token: saved.token,
      body: { name, type, initialBalance: Number(initialBalance) },
    });
    console.log(renderSuccess(`Conta criada: #${acc.id} ${acc.name} (${brl(acc.balance)})`));
    return;
  }

  if (cmd === 'add') {
    const [, type, accountId, category, description, amount, date] = args;
    const tx = await apiRequest('/api/v1/transactions', {
      method: 'POST',
      token: saved.token,
      body: {
        accountId: Number(accountId),
        type,
        category,
        description,
        amount: Number(String(amount).replace(',', '.')),
        date,
      },
    });
    console.log(renderSuccess(`Lancamento #${tx.id} salvo: ${tx.type} ${brl(tx.amount)} (${tx.category})`));
    return;
  }

  if (cmd === 'del' || cmd === 'transaction-delete') {
    const id = Number(args[1]);
    if (!Number.isInteger(id) || id < 1) throw new Error('Informe um ID de lancamento valido.');
    await apiRequest(`/api/v1/transactions/${id}`, {
      method: 'DELETE',
      token: saved.token,
    });
    console.log(renderSuccess(`Lancamento #${id} excluido.`));
    return;
  }

  if (cmd === 'account-delete') {
    const id = Number(args[1]);
    if (!Number.isInteger(id) || id < 1) throw new Error('Informe um ID de conta valido.');
    await apiRequest(`/api/v1/accounts/${id}`, {
      method: 'DELETE',
      token: saved.token,
    });
    console.log(renderSuccess(`Conta #${id} excluida.`));
    return;
  }

  if (cmd === 'budget') {
    const [, category, limitAmount] = args;
    const b = await apiRequest('/api/v1/budgets', {
      method: 'POST',
      token: saved.token,
      body: { category, limitAmount: Number(String(limitAmount).replace(',', '.')) },
    });
    console.log(renderSuccess(`Teto definido: ${b.category} -> ${brl(b.limitAmount)}`));
    return;
  }

  console.error(`Comando desconhecido: ${cmd}. Use "help".`);
  process.exit(1);
}

// --- Full-Screen Interactive TUI Mode ---
async function runInteractiveTui() {
  const saved = loadSavedSession();
  const state = {
    token: saved?.token || null,
    userName: saved?.name || '',
    userEmail: saved?.email || '',
    authEmail: saved?.email || '',
    registerMode: false,
    authFocus: 0,
    authName: '',
    authEmail: '',
    authPass: '',
    activeTab: 0, // 0: Overview, 1: Transactions, 2: New, 3: Accounts, 4: Budgets
    selectedTxIdx: 0,
    selectedAccountIdx: 0,
    accountListMode: false,
    txFocus: 0, // 0: conta, 1: cat, 2: desc, 3: valor, 4: data
    txType: 'DESPESA',
    txAccountIdx: 0,
    txCat: '',
    txDesc: '',
    txAmount: '',
    txDate: new Date().toISOString().slice(0, 10),
    accFocus: 0, // 0: accName, 1: accType, 2: accBal, 3: budgetCat, 4: budgetLim
    accName: '',
    accTypeIdx: 0,
    accBalance: '0',
    budgetCat: '',
    budgetLimit: '',
    dashboard: null,
    status: REMOTE_HOST ? `Conectado a ${REMOTE_HOST}:${REMOTE_PORT}` : `Conectado em ${BASE_URL}`,
  };

  const ACCOUNT_TYPES = ['CORRENTE', 'POUPANCA', 'INVESTIMENTO', 'CARTEIRA'];

  async function refresh() {
    if (!state.token) return;
    try {
      state.dashboard = await apiRequest('/api/v1/dashboard', { token: state.token });
      state.status = `Sincronizado as ${new Date().toLocaleTimeString('pt-BR')}`;
    } catch (err) {
      state.status = `Erro: ${err.message}`;
      if (String(err.message).includes('401') || String(err.message).toLowerCase().startsWith('sess')) {
        state.token = null;
        state.userName = '';
        fs.rmSync(SESSION_FILE, { force: true });
      }
    }
  }

  function render() {
    const w = Math.max(60, Math.min(180, process.stdout.columns || 80));
    const h = Math.max(8, process.stdout.rows || 24);
    const out = [ANSI.clear];

    if (!state.token) {
      const modeTitle = state.registerMode ? 'Criar Nova Conta' : 'Entrar na Sua Conta';
      const f = (idx, label, val, mask = false) => {
        const active = state.authFocus === idx;
        const shown = mask ? '*'.repeat(val.length) : val;
        const prefix = active ? `${ANSI.cyan}> ${ANSI.bold}` : '  ';
        return `${prefix}${padRight(label + ':', 10)} ${shown}${active ? '_' : ''}${ANSI.reset}`;
      };
      const lines = [
        `${ANSI.bold}${ANSI.cyan}${modeTitle}${ANSI.reset}`,
        '',
      ];
      if (state.registerMode) lines.push(f(0, 'Nome', state.authName));
      lines.push(f(state.registerMode ? 1 : 0, 'E-mail', state.authEmail));
      lines.push(f(state.registerMode ? 2 : 1, 'Senha', state.authPass, true));
      lines.push('');
      lines.push(`${ANSI.yellow}${state.status}${ANSI.reset}`);
      lines.push(`${ANSI.dim}[Tab] Campos  [Enter] Confirmar  [F2] Login/Cadastro  [Esc] Sair${ANSI.reset}`);
      out.push(box('FinTerm - Access TLS', lines, w));
      writeScreen(out, w, h, true);
      return;
    }

    const tabs = ['[F1] Visao Geral', '[F2] Lancamentos', '[F3] + Novo', '[F4] Contas', '[F7] Orcamentos']
      .map((label, i) => (i === state.activeTab ? `${ANSI.bgCyan}${ANSI.bold} ${label} ${ANSI.reset}` : ` ${label} `))
      .join('  ');

    out.push(
      box(
        `FinTerm -- ${state.userName} -- [o HTTPS]`,
        [tabs],
        w,
      ),
    );

    const d = state.dashboard;
    if (!d) {
      out.push(box('Sincronizando', ['Carregando dados do servidor...'], w));
    } else if (state.activeTab === 0) {
      const cardGap = 2;
      const cardWidth = Math.floor((w - cardGap * 2) / 3);
      const cardWidths = [cardWidth, cardWidth, w - cardWidth * 2 - cardGap * 2];
      const summaryCards = [
        box('Saldo Total', [
          `${ANSI.cyan}${ANSI.bold}${brl(d.totalBalance)}${ANSI.reset}`,
          `${d.totalBalance < 0 ? 'Saldo negativo' : 'Saldo disponivel'}`,
        ], cardWidths[0]),
        box('Entradas (mes)', [
          `${ANSI.green}${ANSI.bold}+ ${brl(d.monthIncome)}${ANSI.reset}`,
          'Recebimentos no mes',
        ], cardWidths[1], 'green'),
        box('Saidas (mes)', [
          `${ANSI.red}${ANSI.bold}- ${brl(d.monthExpense)}${ANSI.reset}`,
          'Despesas no mes',
        ], cardWidths[2], 'red'),
      ];
      if (w >= 90) {
        out.push(joinPanels(summaryCards, cardWidths, cardGap));
      } else {
        out.push(...summaryCards);
      }

      const ratio = d.monthIncome > 0 ? Math.min(1, d.monthExpense / d.monthIncome) : d.monthExpense > 0 ? 1 : 0;
      const pct = d.monthIncome > 0 ? (d.monthExpense / d.monthIncome) * 100 : d.monthExpense > 0 ? 100 : 0;
      const barWidth = Math.max(10, Math.min(32, w - 48));
      const filled = Math.round(ratio * barWidth);
      const bar = `${ratio > 0.85 ? ANSI.red : ANSI.green}${'#'.repeat(filled)}${ANSI.dim}${'.'.repeat(barWidth - filled)}${ANSI.reset}`;
      out.push(
        box(
          'Saude do Orcamento',
          [`Gastos / Entradas (${pct.toFixed(1)}%) [${bar}]`],
          w,
        ),
      );

      const txLines = [
        `${ANSI.bold}${padRight('Data', 11)} | ${padRight('Tipo', 8)} | ${padRight('Categoria', 14)} | ${padRight('Descricao', Math.max(14, w - 62))} | ${padLeft('Valor', 14)}${ANSI.reset}`,
      ];
      if (d.recentTransactions.length === 0) {
        txLines.push(`${ANSI.dim}Nenhum lancamento registrado. Pressione [F3] para criar o primeiro.${ANSI.reset}`);
      } else {
        for (const tx of d.recentTransactions.slice(0, 8)) {
          const col = tx.type === 'RECEITA' ? ANSI.green : ANSI.red;
          const sign = tx.type === 'RECEITA' ? '+' : '-';
          txLines.push(
            `${padRight(tx.date, 11)} | ${col}${padRight(tx.type, 8)}${ANSI.reset} | ${padRight(tx.category, 14)} | ${padRight(tx.description, Math.max(14, w - 62))} | ${col}${padLeft(`${sign} ${brl(tx.amount)}`, 14)}${ANSI.reset}`,
          );
        }
      }
      out.push(box('Ultimos Lancamentos', txLines, w));
    } else if (state.activeTab === 1) {
      const txLines = [
        `${ANSI.bold}  ${padRight('Data', 11)} | ${padRight('Tipo', 8)} | ${padRight('Conta', 14)} | ${padRight('Descricao', Math.max(12, w - 68))} | ${padLeft('Valor', 14)}${ANSI.reset}`,
      ];
      if (d.recentTransactions.length === 0) {
        txLines.push(`${ANSI.dim}Nenhum lancamento encontrado.${ANSI.reset}`);
      } else {
        d.recentTransactions.slice(0, 15).forEach((tx, idx) => {
          const sel = idx === state.selectedTxIdx;
          const col = tx.type === 'RECEITA' ? ANSI.green : ANSI.red;
          const marker = sel ? `${ANSI.cyan}>${ANSI.reset}` : ' ';
          txLines.push(
            `${marker} ${padRight(tx.date, 11)} | ${col}${padRight(tx.type, 8)}${ANSI.reset} | ${padRight(tx.accountName, 14)} | ${padRight(tx.description, Math.max(12, w - 68))} | ${col}${padLeft(brl(tx.amount), 14)}${ANSI.reset}`,
          );
        });
      }
      txLines.push(`${ANSI.dim}[^/v] Selecionar  [Del] Excluir lancamento selecionado${ANSI.reset}`);
      out.push(box('Todos os Lancamentos', txLines, w));
    } else if (state.activeTab === 2) {
      const acc = d.accounts[state.txAccountIdx] || d.accounts[0];
      const f = (idx, label, val) => {
        const active = state.txFocus === idx;
        return `${active ? `${ANSI.cyan}> ` : '  '}${padRight(label + ':', 12)} ${val}${active ? '_' : ''}${ANSI.reset}`;
      };
      const typeCol = state.txType === 'RECEITA' ? ANSI.green : ANSI.red;
      out.push(
        box(
          'Novo Lancamento',
          [
            `Tipo: ${typeCol}${ANSI.bold}${state.txType}${ANSI.reset}  ${ANSI.dim}([F6] alternar DESPESA / RECEITA)${ANSI.reset}`,
            f(0, 'Conta', acc ? `${acc.name} (${brl(acc.balance)}) [<-/->]` : '-'),
            f(1, 'Categoria', state.txCat),
            f(2, 'Descricao', state.txDesc),
            f(3, 'Valor (R$)', state.txAmount),
            f(4, 'Data', state.txDate),
            '',
            `${ANSI.dim}[Tab] Proximo campo  [Enter] Salvar lancamento${ANSI.reset}`,
          ],
          w,
        ),
      );
    } else if (state.activeTab === 3) {
      const accLines = d.accounts.map((a, idx) => {
        const selected = idx === state.selectedAccountIdx;
        const marker = selected ? `${ANSI.cyan}>${ANSI.reset}` : ' ';
        return `${marker} #${a.id} | ${padRight(a.name, 24)} | ${padRight(a.type, 13)} | ${ANSI.cyan}${padLeft(brl(a.balance), 16)}${ANSI.reset}`;
      });
      out.push(box(state.accountListMode ? 'Suas Contas - Lista selecionada' : 'Suas Contas', accLines.length ? accLines : ['Nenhuma conta cadastrada.'], w));

      const f = (idx, label, val) => {
        const active = state.accFocus === idx;
        return `${active ? `${ANSI.cyan}> ` : '  '}${padRight(label + ':', 16)} ${val}${active ? '_' : ''}${ANSI.reset}`;
      };
      out.push(
        box(
          'Criar Conta / Definir Teto',
          [
            f(0, 'Nova Conta', state.accName),
            f(1, 'Tipo [<-/->]', ACCOUNT_TYPES[state.accTypeIdx]),
            f(2, 'Saldo Inicial', state.accBalance),
            f(3, 'Teto Categoria', state.budgetCat),
            f(4, 'Teto Valor', state.budgetLimit),
            `${ANSI.dim}[Tab] Navegar  [Enter] Proximo/Salvar  [F8] Focar lista/formulario  [Del] Excluir conta selecionada${ANSI.reset}`,
          ],
          w,
        ),
      );
    } else {
      const budgetLines = (d.budgets || []).map((budget) => {
        const expense = (d.expensesByCategory || []).find((item) => item.category.toLowerCase() === budget.category.toLowerCase());
        const spent = Number(expense?.total || 0);
        const ratio = budget.limitAmount > 0 ? Math.min(1, spent / budget.limitAmount) : 0;
        const barWidth = Math.max(8, Math.min(24, w - 52));
        const filled = Math.round(ratio * barWidth);
        const tone = ratio >= 1 ? ANSI.red : ratio >= 0.8 ? ANSI.yellow : ANSI.green;
        const bar = `${tone}${'#'.repeat(filled)}${ANSI.dim}${'.'.repeat(barWidth - filled)}${ANSI.reset}`;
        return `${padRight(budget.category, 20)} ${padLeft(brl(spent), 14)} / ${padLeft(brl(budget.limitAmount), 14)} ${bar} ${(ratio * 100).toFixed(0)}%`;
      });
      out.push(box('Limites por categoria', budgetLines.length ? budgetLines : ['Nenhum orcamento cadastrado. Use F4 para definir um teto.'], w));
      out.push(box('Como ler', ['Verde: dentro do limite', 'Amarelo: 80% ou mais do limite', 'Vermelho: limite atingido ou ultrapassado'], w));
    }

    out.push(
      `${ANSI.yellow} ${state.status}${ANSI.reset}`,
    );
    out.push(
      `${ANSI.dim} [F1] Visao Geral [F2] Lancamentos [F3] Novo [F4] Contas [F5] Atualizar [F6] Receita/Despesa [F7] Orcamentos [F8] Foco lista/form [F9] Logout [Esc] Sair${ANSI.reset}`,
    );

    writeScreen(out, w, h);
  }

  if (state.token) {
    await refresh();
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new Error('A interface interativa precisa de um terminal real com entrada raw e suporte ANSI/VT. Use um terminal compatível ou o modo OpenSSL.');
  }

  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  if (process.stdout.isTTY) {
    process.stdout.write(ANSI.enterAltScreen + ANSI.hideCursor);
  }
  process.stdout.on('resize', render);
  render();

  const cleanupAndExit = () => {
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdout.off('resize', render);
    if (rpcSocket && !rpcSocket.destroyed) rpcSocket.end();
    const restoreTerminal = ANSI.showCursor + ANSI.clear + ANSI.exitAltScreen;
    process.stdout.write(restoreTerminal, () => process.exit(0));
  };

  process.stdin.on('keypress', async (str, key) => {
    if (key.ctrl && key.name === 'c') {
      cleanupAndExit();
      return;
    }
    if (key.name === 'escape') {
      cleanupAndExit();
      return;
    }

    if (!state.token) {
      const maxFocus = state.registerMode ? 2 : 1;
      if (key.name === 'f2') {
        state.registerMode = !state.registerMode;
        state.authFocus = 0;
        state.status = state.registerMode ? 'Modo Cadastro ativo' : 'Modo Login ativo';
        render();
        return;
      }
      if (key.name === 'tab' || key.name === 'down') {
        const direction = key.name === 'tab' && key.shift ? -1 : 1;
        state.authFocus = (state.authFocus + direction + maxFocus + 1) % (maxFocus + 1);
        render();
        return;
      }
      if (key.name === 'up') {
        state.authFocus = (state.authFocus + maxFocus) % (maxFocus + 1);
        render();
        return;
      }
      if (key.name === 'return' && state.authFocus < maxFocus) {
        state.authFocus += 1;
        render();
        return;
      }
      if (key.name === 'return') {
        state.status = 'Autenticando...';
        render();
        try {
          const endpoint = state.registerMode ? '/api/v1/auth/register' : '/api/v1/auth/login';
          const body = state.registerMode
            ? { name: state.authName, email: state.authEmail, password: state.authPass }
            : { email: state.authEmail, password: state.authPass };
          const res = await apiRequest(endpoint, { method: 'POST', body });
          state.token = res.token;
          state.userName = res.name;
          state.userEmail = res.email;
          saveSession(res);
          await refresh();
        } catch (err) {
          state.status = `Erro: ${err.message}`;
        }
        render();
        return;
      }
      const field = state.registerMode
        ? ['authName', 'authEmail', 'authPass'][state.authFocus]
        : ['authEmail', 'authPass'][state.authFocus];
      if (key.name === 'backspace') {
        state[field] = state[field].slice(0, -1);
        render();
        return;
      }
      if (str && !key.ctrl && !key.meta && str.length === 1 && str >= ' ') {
        state[field] += str;
        render();
      }
      return;
    }

    // Authenticated global keys
    if (key.name === 'f1') { state.activeTab = 0; render(); return; }
    if (key.name === 'f2') { state.activeTab = 1; render(); return; }
    if (key.name === 'f3') { state.activeTab = 2; render(); return; }
    if (key.name === 'f4') { state.activeTab = 3; state.accountListMode = false; render(); return; }
    if (key.name === 'f5') { await refresh(); render(); return; }
    if (key.name === 'f7') { state.activeTab = 4; render(); return; }
    if (key.name === 'f8' && state.activeTab === 3) { state.accountListMode = !state.accountListMode; render(); return; }
    if (key.name === 'f9') {
      fs.rmSync(SESSION_FILE, { force: true });
      state.token = null;
      state.userName = '';
      state.authPass = '';
      state.registerMode = false;
      state.authFocus = 0;
      state.status = 'Sessao encerrada. Entre novamente.';
      render();
      return;
    }
    if (key.name === 'f6' && state.activeTab === 2) {
      state.txType = state.txType === 'DESPESA' ? 'RECEITA' : 'DESPESA';
      render();
      return;
    }

    if (state.activeTab === 1 && state.dashboard) {
      const list = state.dashboard.recentTransactions.slice(0, 15);
      if (key.name === 'down' && list.length > 0) {
        state.selectedTxIdx = Math.min(list.length - 1, state.selectedTxIdx + 1);
        render();
        return;
      }
      if (key.name === 'up' && list.length > 0) {
        state.selectedTxIdx = Math.max(0, state.selectedTxIdx - 1);
        render();
        return;
      }
      if (key.name === 'delete' && list[state.selectedTxIdx]) {
        try {
          await apiRequest(`/api/v1/transactions/${list[state.selectedTxIdx].id}`, {
            method: 'DELETE',
            token: state.token,
          });
          state.selectedTxIdx = Math.max(0, state.selectedTxIdx - 1);
          await refresh();
          state.status = 'Lancamento excluido';
        } catch (err) {
          state.status = `Erro: ${err.message}`;
        }
        render();
        return;
      }
    }

    if (state.activeTab === 2 && state.dashboard) {
      if (key.name === 'tab' || key.name === 'down') {
        const direction = key.name === 'tab' && key.shift ? -1 : 1;
        state.txFocus = (state.txFocus + direction + 5) % 5;
        render();
        return;
      }
      if (key.name === 'up') {
        state.txFocus = (state.txFocus + 4) % 5;
        render();
        return;
      }
      if (state.txFocus === 0 && (key.name === 'right' || key.name === 'left')) {
        const len = state.dashboard.accounts.length || 1;
        state.txAccountIdx = (state.txAccountIdx + (key.name === 'right' ? 1 : len - 1)) % len;
        render();
        return;
      }
      if (key.name === 'return' && state.txFocus < 4) {
        state.txFocus += 1;
        render();
        return;
      }
      if (key.name === 'return') {
        try {
          const acc = state.dashboard.accounts[state.txAccountIdx] || state.dashboard.accounts[0];
          const amount = Number(state.txAmount.replace(',', '.').trim());
          await apiRequest('/api/v1/transactions', {
            method: 'POST',
            token: state.token,
            body: {
              accountId: acc.id,
              type: state.txType,
              category: state.txCat,
              description: state.txDesc,
              amount,
              date: state.txDate,
            },
          });
          state.txCat = '';
          state.txDesc = '';
          state.txAmount = '';
          await refresh();
          state.activeTab = 0;
          state.status = 'Lancamento salvo!';
        } catch (err) {
          state.status = `Erro: ${err.message}`;
        }
        render();
        return;
      }
      const map = { 1: 'txCat', 2: 'txDesc', 3: 'txAmount', 4: 'txDate' };
      const fName = map[state.txFocus];
      if (fName) {
        if (key.name === 'backspace') { state[fName] = state[fName].slice(0, -1); render(); return; }
        if (str && !key.ctrl && !key.meta && str.length === 1 && str >= ' ') {
          state[fName] += str;
          render();
        }
      }
      return;
    }

    if (state.activeTab === 3) {
      if (state.accountListMode) {
        const accounts = state.dashboard.accounts;
        if ((key.name === 'down' || key.name === 'up') && accounts.length > 0) {
          const delta = key.name === 'down' ? 1 : -1;
          state.selectedAccountIdx = (state.selectedAccountIdx + delta + accounts.length) % accounts.length;
          render();
          return;
        }
        if (key.name === 'return') { state.accountListMode = false; state.accFocus = 0; render(); return; }
        if (key.name === 'delete' && accounts[state.selectedAccountIdx]) {
          const selected = accounts[state.selectedAccountIdx];
          try {
            await apiRequest(`/api/v1/accounts/${selected.id}`, { method: 'DELETE', token: state.token });
            state.selectedAccountIdx = Math.max(0, state.selectedAccountIdx - 1);
            await refresh();
            state.status = `Conta #${selected.id} excluida.`;
          } catch (err) {
            state.status = `Erro: ${err.message}`;
          }
          render();
          return;
        }
        if (key.name === 'tab' || key.name === 'f8') { state.accountListMode = false; render(); return; }
        return;
      }
      if (key.name === 'tab' || key.name === 'down') {
        const direction = key.name === 'tab' && key.shift ? -1 : 1;
        state.accFocus = (state.accFocus + direction + 5) % 5;
        render();
        return;
      }
      if (key.name === 'up') {
        state.accFocus = (state.accFocus + 4) % 5;
        render();
        return;
      }
      if (state.accFocus === 1 && (key.name === 'right' || key.name === 'left')) {
        state.accTypeIdx = (state.accTypeIdx + (key.name === 'right' ? 1 : ACCOUNT_TYPES.length - 1)) % ACCOUNT_TYPES.length;
        render();
        return;
      }
      if (key.name === 'return' && (state.accFocus === 0 || state.accFocus === 1 || state.accFocus === 3)) {
        state.accFocus += 1;
        render();
        return;
      }
      if (key.name === 'return') {
        try {
          if (state.accFocus === 2) {
            await apiRequest('/api/v1/accounts', {
              method: 'POST',
              token: state.token,
              body: {
                name: state.accName,
                type: ACCOUNT_TYPES[state.accTypeIdx],
                initialBalance: Number(state.accBalance.replace(',', '.').trim() || '0'),
              },
            });
            state.accName = '';
            state.accBalance = '0';
            await refresh();
            state.status = 'Conta criada!';
          } else {
            await apiRequest('/api/v1/budgets', {
              method: 'POST',
              token: state.token,
              body: {
                category: state.budgetCat,
                limitAmount: Number(state.budgetLimit.replace(',', '.').trim()),
              },
            });
            state.budgetCat = '';
            state.budgetLimit = '';
            await refresh();
            state.status = 'Teto salvo!';
          }
        } catch (err) {
          state.status = `Erro: ${err.message}`;
        }
        render();
        return;
      }
      const map = { 0: 'accName', 2: 'accBalance', 3: 'budgetCat', 4: 'budgetLimit' };
      const fName = map[state.accFocus];
      if (fName) {
        if (key.name === 'backspace') { state[fName] = state[fName].slice(0, -1); render(); return; }
        if (str && !key.ctrl && !key.meta && str.length === 1 && str >= ' ') {
          state[fName] += str;
          render();
        }
      }
    }
  });
}

const args = process.argv.slice(2);

async function main() {
  try {
    if (REMOTE_HOST) await connectRemoteApi();
    if (args.length > 0) await runCliArgs(args);
    else await runInteractiveTui();
  } catch (err) {
    console.error('Erro: ' + err.message);
    process.exitCode = 1;
  } finally {
    if (rpcSocket && !rpcSocket.destroyed) rpcSocket.end();
  }
}

await main();
