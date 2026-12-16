#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const BASE_URL = (process.env.FINTERM_URL || '__DEFAULT_SERVER_URL__').replace(/\/+$/, '');
const SESSION_FILE = path.join(os.homedir(), '.finterm-session.json');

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

function brl(value) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    Number.isFinite(Number(value)) ? Number(value) : 0,
  );
}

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
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function padRight(str, len) {
  const s = String(str ?? '');
  if (s.length >= len) return s.slice(0, Math.max(0, len - 1)) + (len > 1 ? '…' : '');
  return s + ' '.repeat(len - s.length);
}

function padLeft(str, len) {
  const s = String(str ?? '');
  if (s.length >= len) return s.slice(0, len);
  return ' '.repeat(len - s.length) + s;
}

function box(title, lines, width, borderColor = ANSI.cyan) {
  const inner = Math.max(30, width - 2);
  const titleText = title ? ` ${title} ` : '';
  const topDashes = Math.max(0, inner - 1 - titleText.length);
  const top = `${borderColor}╭─${ANSI.bold}${titleText}${ANSI.reset}${borderColor}${'─'.repeat(topDashes)}╮${ANSI.reset}`;
  const bottom = `${borderColor}╰${'─'.repeat(inner)}╯${ANSI.reset}`;
  const body = lines.map((line) => {
    const visible = line.replace(/\x1b\[[0-9;]*m/g, '');
    const spaces = Math.max(0, inner - 2 - visible.length);
    return `${borderColor}│${ANSI.reset} ${line}${' '.repeat(spaces)} ${borderColor}│${ANSI.reset}`;
  });
  return [top, ...body, bottom].join('\n');
}

// --- One-shot CLI mode ---
async function runCliArgs(args) {
  const cmd = args[0];
  const saved = loadSavedSession();

  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(`FinTerm CLI (${BASE_URL})
Uso:
  node finterm.mjs                                      Inicia TUI interativa
  node finterm.mjs register <nome> <email> <senha>      Cria conta e salva sessão
  node finterm.mjs login <email> <senha>                Autentica e salva sessão
  node finterm.mjs dashboard                            Mostra resumo financeiro
  node finterm.mjs accounts                             Lista contas bancárias
  node finterm.mjs account-add <nome> [tipo] [saldo]    Cria nova conta
  node finterm.mjs add <TIPO> <contaId> <cat> <desc> <valor> [YYYY-MM-DD]
  node finterm.mjs del <lancamentoId>                   Exclui lançamento
  node finterm.mjs budget <categoria> <teto>            Define teto mensal`);
    return;
  }

  if (cmd === 'register') {
    const [, name, email, password] = args;
    const res = await apiRequest('/api/v1/auth/register', {
      method: 'POST',
      body: { name, email, password },
    });
    saveSession(res);
    console.log(`Cadastro realizado: ${res.name} (${res.email})`);
    return;
  }

  if (cmd === 'login') {
    const [, email, password] = args;
    const res = await apiRequest('/api/v1/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    saveSession(res);
    console.log(`Conectado como ${res.name} (${res.email})`);
    return;
  }

  if (!saved?.token) {
    console.error('Não autenticado. Execute: node finterm.mjs login <email> <senha>');
    process.exit(1);
  }

  if (cmd === 'dashboard') {
    const d = await apiRequest('/api/v1/dashboard', { token: saved.token });
    console.log(`Saldo Total: ${brl(d.totalBalance)} | Entradas: +${brl(d.monthIncome)} | Saídas: -${brl(d.monthExpense)}`);
    for (const tx of d.recentTransactions.slice(0, 10)) {
      console.log(`${tx.date} | ${tx.type.padEnd(7)} | ${tx.accountName} | ${tx.category} | ${tx.description} | ${brl(tx.amount)}`);
    }
    return;
  }

  if (cmd === 'accounts') {
    const d = await apiRequest('/api/v1/dashboard', { token: saved.token });
    for (const acc of d.accounts) {
      console.log(`#${acc.id} | ${acc.name} | ${acc.type} | ${brl(acc.balance)}`);
    }
    return;
  }

  if (cmd === 'account-add') {
    const [, name, type = 'CORRENTE', initialBalance = '0'] = args;
    const acc = await apiRequest('/api/v1/accounts', {
      method: 'POST',
      token: saved.token,
      body: { name, type, initialBalance: Number(initialBalance) },
    });
    console.log(`Conta criada: #${acc.id} ${acc.name} (${brl(acc.balance)})`);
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
    console.log(`Lançamento #${tx.id} salvo: ${tx.type} ${brl(tx.amount)} (${tx.category})`);
    return;
  }

  if (cmd === 'del') {
    await apiRequest(`/api/v1/transactions/${Number(args[1])}`, {
      method: 'DELETE',
      token: saved.token,
    });
    console.log(`Lançamento #${args[1]} excluído.`);
    return;
  }

  if (cmd === 'budget') {
    const [, category, limitAmount] = args;
    const b = await apiRequest('/api/v1/budgets', {
      method: 'POST',
      token: saved.token,
      body: { category, limitAmount: Number(String(limitAmount).replace(',', '.')) },
    });
    console.log(`Teto definido: ${b.category} -> ${brl(b.limitAmount)}`);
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
    authMenu: !saved?.token,
    authMenuChoice: '',
    registerMode: false,
    authFocus: 0,
    authName: '',
    authEmail: '',
    authPass: '',
    activeTab: 0, // 0: Visao Geral, 1: Lancamentos, 2: Novo, 3: Contas
    selectedTxIdx: 0,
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
    status: `Conectado em ${BASE_URL}`,
  };

  const ACCOUNT_TYPES = ['CORRENTE', 'POUPANCA', 'INVESTIMENTO', 'CARTEIRA'];

  async function refresh() {
    if (!state.token) return;
    try {
      state.dashboard = await apiRequest('/api/v1/dashboard', { token: state.token });
      state.status = `Sincronizado às ${new Date().toLocaleTimeString('pt-BR')}`;
    } catch (err) {
      state.status = `Erro: ${err.message}`;
      if (String(err.message).includes('401') || String(err.message).includes('Sessão')) {
        state.token = null;
      }
    }
  }

  function render() {
    const w = Math.max(72, Math.min(110, process.stdout.columns || 82));
    const out = [ANSI.clear];

    if (!state.token && state.authMenu) {
      const menu = [
        `${ANSI.bold}${ANSI.cyan}================================${ANSI.reset}`,
        `${ANSI.bold}${ANSI.cyan}             FINTERM${ANSI.reset}`,
        `${ANSI.bold}${ANSI.cyan}================================${ANSI.reset}`,
        '',
        '1) Login',
        '2) Registrar',
        '0) Sair',
        '',
        `Escolha uma opcao: ${state.authMenuChoice}`,
        '',
        `${ANSI.dim}[Digite 1, 2 ou 0 e pressione Enter]${ANSI.reset}`,
      ];
      out.push(menu.join('\\n'));
      process.stdout.write(out.join('\\n') + '\\n');
      return;
    }

    if (!state.token) {
      const modeTitle = state.registerMode ? 'Criar Nova Conta' : 'Entrar na Sua Conta';
      const f = (idx, label, val, mask = false) => {
        const active = state.authFocus === idx;
        const shown = mask ? '•'.repeat(val.length) : val;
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
      out.push(box('FinTerm • Acesso HTTPS/TLS', lines, w));
      process.stdout.write(out.join('\n') + '\n');
      return;
    }

    const tabs = ['[F1] Visão Geral', '[F2] Lançamentos', '[F3] + Novo', '[F4] Contas']
      .map((label, i) => (i === state.activeTab ? `${ANSI.bgCyan}${ANSI.bold} ${label} ${ANSI.reset}` : ` ${label} `))
      .join('  ');

    out.push(
      box(
        `FinTerm ── ${state.userName} ── [● HTTPS]`,
        [tabs],
        w,
      ),
    );

    const d = state.dashboard;
    if (!d) {
      out.push(box('Sincronizando', ['Carregando dados do servidor...'], w));
    } else if (state.activeTab === 0) {
      const cardW = Math.floor((w - 2) / 3);
      out.push(
        box(
          'Resumo Financeiro',
          [
            `${ANSI.cyan}${ANSI.bold}Saldo Total: ${brl(d.totalBalance)}${ANSI.reset}   ${ANSI.green}Entradas: + ${brl(d.monthIncome)}${ANSI.reset}   ${ANSI.red}Saídas: - ${brl(d.monthExpense)}${ANSI.reset}`,
          ],
          w,
        ),
      );

      const ratio = d.monthIncome > 0 ? Math.min(1, d.monthExpense / d.monthIncome) : d.monthExpense > 0 ? 1 : 0;
      const pct = d.monthIncome > 0 ? (d.monthExpense / d.monthIncome) * 100 : d.monthExpense > 0 ? 100 : 0;
      const barWidth = Math.max(16, Math.min(40, cardW));
      const filled = Math.round(ratio * barWidth);
      const bar = `${ratio > 0.85 ? ANSI.red : ANSI.green}${'█'.repeat(filled)}${ANSI.dim}${'░'.repeat(barWidth - filled)}${ANSI.reset}`;
      out.push(
        box(
          'Saúde do Orçamento',
          [`Gastos / Entradas (${pct.toFixed(1)}%) [${bar}]`],
          w,
        ),
      );

      const txLines = [
        `${ANSI.bold}${padRight('Data', 11)} │ ${padRight('Tipo', 8)} │ ${padRight('Categoria', 14)} │ ${padRight('Descrição', Math.max(14, w - 62))} │ ${padLeft('Valor', 14)}${ANSI.reset}`,
      ];
      if (d.recentTransactions.length === 0) {
        txLines.push(`${ANSI.dim}Nenhum lançamento registrado. Pressione [F3] para criar o primeiro.${ANSI.reset}`);
      } else {
        for (const tx of d.recentTransactions.slice(0, 8)) {
          const col = tx.type === 'RECEITA' ? ANSI.green : ANSI.red;
          const sign = tx.type === 'RECEITA' ? '+' : '-';
          txLines.push(
            `${padRight(tx.date, 11)} │ ${col}${padRight(tx.type, 8)}${ANSI.reset} │ ${padRight(tx.category, 14)} │ ${padRight(tx.description, Math.max(14, w - 62))} │ ${col}${padLeft(`${sign} ${brl(tx.amount)}`, 14)}${ANSI.reset}`,
          );
        }
      }
      out.push(box('Últimos Lançamentos', txLines, w));
    } else if (state.activeTab === 1) {
      const txLines = [
        `${ANSI.bold}  ${padRight('Data', 11)} │ ${padRight('Tipo', 8)} │ ${padRight('Conta', 14)} │ ${padRight('Descrição', Math.max(12, w - 68))} │ ${padLeft('Valor', 14)}${ANSI.reset}`,
      ];
      if (d.recentTransactions.length === 0) {
        txLines.push(`${ANSI.dim}Nenhum lançamento encontrado.${ANSI.reset}`);
      } else {
        d.recentTransactions.slice(0, 15).forEach((tx, idx) => {
          const sel = idx === state.selectedTxIdx;
          const col = tx.type === 'RECEITA' ? ANSI.green : ANSI.red;
          const marker = sel ? `${ANSI.cyan}>${ANSI.reset}` : ' ';
          txLines.push(
            `${marker} ${padRight(tx.date, 11)} │ ${col}${padRight(tx.type, 8)}${ANSI.reset} │ ${padRight(tx.accountName, 14)} │ ${padRight(tx.description, Math.max(12, w - 68))} │ ${col}${padLeft(brl(tx.amount), 14)}${ANSI.reset}`,
          );
        });
      }
      txLines.push(`${ANSI.dim}[↑/↓] Selecionar  [Del] Excluir lançamento selecionado${ANSI.reset}`);
      out.push(box('Todos os Lançamentos', txLines, w));
    } else if (state.activeTab === 2) {
      const acc = d.accounts[state.txAccountIdx] || d.accounts[0];
      const f = (idx, label, val) => {
        const active = state.txFocus === idx;
        return `${active ? `${ANSI.cyan}> ` : '  '}${padRight(label + ':', 12)} ${val}${active ? '_' : ''}${ANSI.reset}`;
      };
      const typeCol = state.txType === 'RECEITA' ? ANSI.green : ANSI.red;
      out.push(
        box(
          'Novo Lançamento',
          [
            `Tipo: ${typeCol}${ANSI.bold}${state.txType}${ANSI.reset}  ${ANSI.dim}([F6] alternar DESPESA / RECEITA)${ANSI.reset}`,
            f(0, 'Conta', acc ? `${acc.name} (${brl(acc.balance)}) [←/→]` : '-'),
            f(1, 'Categoria', state.txCat),
            f(2, 'Descrição', state.txDesc),
            f(3, 'Valor (R$)', state.txAmount),
            f(4, 'Data', state.txDate),
            '',
            `${ANSI.dim}[Tab] Próximo campo  [Enter] Salvar lançamento${ANSI.reset}`,
          ],
          w,
        ),
      );
    } else {
      const accLines = d.accounts.map(
        (a) => `#${a.id} │ ${padRight(a.name, 24)} │ ${padRight(a.type, 13)} │ ${ANSI.cyan}${padLeft(brl(a.balance), 16)}${ANSI.reset}`,
      );
      out.push(box('Suas Contas', accLines, w));

      const f = (idx, label, val) => {
        const active = state.accFocus === idx;
        return `${active ? `${ANSI.cyan}> ` : '  '}${padRight(label + ':', 16)} ${val}${active ? '_' : ''}${ANSI.reset}`;
      };
      out.push(
        box(
          'Criar Conta / Definir Teto',
          [
            f(0, 'Nova Conta', state.accName),
            f(1, 'Tipo [←/→]', ACCOUNT_TYPES[state.accTypeIdx]),
            f(2, 'Saldo Inicial', state.accBalance),
            f(3, 'Teto Categoria', state.budgetCat),
            f(4, 'Teto Valor', state.budgetLimit),
            `${ANSI.dim}[Tab] Campos  [Enter] Salvar Conta (campos 0-2) ou Teto (campos 3-4)${ANSI.reset}`,
          ],
          w,
        ),
      );
    }

    out.push(
      `${ANSI.yellow} ${state.status}${ANSI.reset}`,
    );
    out.push(
      `${ANSI.dim} [Tab] Navegar  [F1-F4] Abas  [F5] Atualizar  [Esc] Sair${ANSI.reset}`,
    );

    process.stdout.write(out.join('\n') + '\n');
  }

  if (state.token) {
    await refresh();
  }

  readline.emitKeypressEvents(process.stdin);
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  if (process.stdout.isTTY) {
    process.stdout.write(ANSI.enterAltScreen + ANSI.hideCursor);
  }
  process.stdout.on('resize', render);
  render();

  const cleanupAndExit = () => {
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdout.off('resize', render);
    const restoreTerminal = ANSI.showCursor + ANSI.clear + ANSI.exitAltScreen;
    process.stdout.write(restoreTerminal, () => process.exit(0));
  };

  process.stdin.on('keypress', async (str, key) => {
    if (key.ctrl && key.name === 'c') {
      cleanupAndExit();
      return;
    }
    if (key.name === 'escape') {
      if (!state.token && !state.authMenu) {
        state.authMenu = true;
        state.authMenuChoice = '';
        state.status = 'Selecione Login ou Cadastro';
        render();
        return;
      }
      cleanupAndExit();
      return;
    }

    if (!state.token && state.authMenu) {
      if (key.name === 'backspace') {
        state.authMenuChoice = '';
        render();
        return;
      }
      if (key.name === 'return') {
        const choice = state.authMenuChoice;
        state.authMenuChoice = '';
        if (choice === '1') {
          state.registerMode = false;
          state.authFocus = 0;
          state.authMenu = false;
        } else if (choice === '2') {
          state.registerMode = true;
          state.authFocus = 0;
          state.authMenu = false;
        } else if (choice === '0') {
          cleanupAndExit();
          return;
        } else {
          state.status = 'Digite 1, 2 ou 0 e pressione Enter';
        }
        render();
        return;
      }
      if (str && /^[012]$/.test(str)) {
        state.authMenuChoice = str;
        render();
      }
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
        state.authFocus = (state.authFocus + 1) % (maxFocus + 1);
        render();
        return;
      }
      if (key.name === 'up') {
        state.authFocus = (state.authFocus + maxFocus) % (maxFocus + 1);
        render();
        return;
      }
      if (key.name === 'return') {
        try {
          const endpoint = state.registerMode ? '/api/v1/auth/register' : '/api/v1/auth/login';
          const body = state.registerMode
            ? { name: state.authName, email: state.authEmail, password: state.authPass }
            : { email: state.authEmail, password: state.authPass };
          const res = await apiRequest(endpoint, { method: 'POST', body });
          state.token = res.token;
          state.authMenu = false;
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
    if (key.name === 'f4') { state.activeTab = 3; render(); return; }
    if (key.name === 'f5') { await refresh(); render(); return; }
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
          state.status = 'Lançamento excluído';
        } catch (err) {
          state.status = `Erro: ${err.message}`;
        }
        render();
        return;
      }
    }

    if (state.activeTab === 2 && state.dashboard) {
      if (key.name === 'tab' || key.name === 'down') {
        state.txFocus = (state.txFocus + 1) % 5;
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
          state.status = 'Lançamento salvo!';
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
      if (key.name === 'tab' || key.name === 'down') {
        state.accFocus = (state.accFocus + 1) % 5;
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
      if (key.name === 'return') {
        try {
          if (state.accFocus <= 2) {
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
if (args.length > 0) {
  runCliArgs(args).catch((err) => {
    console.error(`Erro: ${err.message}`);
    process.exit(1);
  });
} else {
  runInteractiveTui().catch((err) => {
    console.error(`Erro: ${err.message}`);
    process.exit(1);
  });
}
