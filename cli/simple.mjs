import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { stdin, stdout } from 'node:process';
import {
  formatBRL,
  renderAccounts,
  renderBudgets,
  renderDashboard,
  renderError,
  renderHelp,
  renderSuccess,
  renderTransactions,
} from './format.mjs';

const SESSION_FILE = path.join(os.homedir(), '.finterm-session.json');
const SIMPLE_PREFACE = 'FINTERM-SIMPLE/1\r\n';

function loadSession() {
  try {
    return JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function saveSession(session) {
  fs.writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2), { mode: 0o600 });
  try {
    fs.chmodSync(SESSION_FILE, 0o600);
  } catch {
    // Windows does not provide POSIX permission semantics.
  }
}

function clearSession() {
  try {
    fs.rmSync(SESSION_FILE, { force: true });
  } catch {
    // Nothing to clear.
  }
}

async function askLine(question) {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

async function askSecret(question) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    throw new Error('A senha precisa ser digitada em um terminal interativo.');
  }

  stdout.write(question);
  readline.emitKeypressEvents(stdin);
  stdin.setRawMode(true);
  stdin.resume();

  return new Promise((resolve, reject) => {
    let value = '';
    const cleanup = () => {
      stdin.off('keypress', onKeypress);
      stdin.setRawMode(false);
      stdin.pause();
    };
    const onKeypress = (character, key) => {
      if (key?.ctrl && key.name === 'c') {
        cleanup();
        stdout.write('\r\n');
        reject(new Error('Operacao cancelada.'));
        return;
      }
      if (key?.name === 'return') {
        cleanup();
        stdout.write('\r\n');
        resolve(value);
        return;
      }
      if (key?.name === 'backspace') {
        value = value.slice(0, -1);
        return;
      }
      if (character && !key?.ctrl && !key?.meta && character.length === 1 && character >= ' ') {
        value += character;
      }
    };
    stdin.on('keypress', onKeypress);
  });
}

function createRpc(socket) {
  let buffer = '';
  let nextId = 1;
  let terminalQueryHandled = false;
  const sizeQuery = String.fromCharCode(27) + '[18t';
  const pending = new Map();

  const rejectAll = (error) => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  };

  socket.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    if (!terminalQueryHandled) {
      const queryIndex = buffer.indexOf(sizeQuery);
      if (queryIndex >= 0) {
        buffer = buffer.slice(0, queryIndex) + buffer.slice(queryIndex + sizeQuery.length);
        terminalQueryHandled = true;
      } else if (sizeQuery.startsWith(buffer) && buffer.length < sizeQuery.length) {
        return;
      } else {
        terminalQueryHandled = true;
      }
    }
    let newline = buffer.indexOf(String.fromCharCode(10));
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf(String.fromCharCode(10));
      if (!line) continue;
      try {
        const response = JSON.parse(line);
        const entry = pending.get(response.id);
        if (!entry) continue;
        pending.delete(response.id);
        clearTimeout(entry.timer);
        if (response.status >= 400) {
          entry.reject(new Error(response.body?.error || `HTTP ${response.status}`));
        } else {
          entry.resolve(response.body);
        }
      } catch {
        // Ignore non-JSON terminal control bytes sent before simple mode starts.
      }
    }
  });

  socket.on('error', (error) => rejectAll(error));
  socket.on('close', () => rejectAll(new Error('A conexao com o FinTerm foi encerrada.')));

  socket.write(SIMPLE_PREFACE);

  return (method, route, body, token) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('O servidor demorou para responder.'));
    }, 20_000);
    pending.set(id, { resolve, reject, timer });
    socket.write(`${JSON.stringify({ id, method, route, body, token })}${String.fromCharCode(10)}`);
  });
}

function numberValue(value, label) {
  const parsed = Number(String(value ?? '').replace(',', '.'));
  if (!Number.isFinite(parsed)) throw new Error(`${label} invalido.`);
  return parsed;
}

export async function runSimpleClient(socket, args) {
  const rpc = createRpc(socket);
  const [command = 'help', ...values] = args;
  let session = loadSession();

  const request = (method, route, body) =>
    rpc(method, route, body, session?.token);

  try {
    if (command === 'help' || command === '--help' || command === '-h') {
      stdout.write(renderHelp());
      return;
    }

    if (command === 'login') {
      const email = values[0] || await askLine('E-mail: ');
      const password = await askSecret('Senha: ');
      session = await request('POST', '/api/v1/auth/login', { email, password });
      saveSession(session);
      stdout.write(renderSuccess(`Conectado como ${session.name} (${session.email})`) + '\r\n');
      return;
    }

    if (command === 'register') {
      const name = values[0] || await askLine('Nome: ');
      const email = values[1] || await askLine('E-mail: ');
      const password = await askSecret('Senha: ');
      session = await request('POST', '/api/v1/auth/register', { name, email, password });
      saveSession(session);
      stdout.write(renderSuccess(`Conta criada para ${session.name} (${session.email})`) + '\r\n');
      return;
    }

    if (command === 'logout') {
      clearSession();
      stdout.write(renderSuccess('Sessao local encerrada.') + '\r\n');
      return;
    }

    if (!session?.token) {
      throw new Error('Voce ainda nao esta autenticado. Execute: node cli/connect.mjs HOST PORT --simple login EMAIL');
    }

    if (command === 'dashboard' || command === 'summary') {
      const dashboard = await request('GET', '/api/v1/dashboard');
      stdout.write(renderDashboard(dashboard, session.name) + String.fromCharCode(13, 10));
      return;
    }

    if (command === 'accounts') {
      const dashboard = await request('GET', '/api/v1/dashboard');
      stdout.write(renderAccounts(dashboard.accounts) + String.fromCharCode(13, 10));
      return;
    }

    if (command === 'transactions') {
      const limit = Math.max(1, Math.min(50, Number(values[0] || 20)));
      const dashboard = await request('GET', '/api/v1/dashboard');
      stdout.write(renderTransactions(dashboard.recentTransactions.slice(0, limit)) + String.fromCharCode(13, 10));
      return;
    }

    if (command === 'budgets') {
      const dashboard = await request('GET', '/api/v1/dashboard');
      stdout.write(renderBudgets(dashboard) + String.fromCharCode(13, 10));
      return;
    }

    if (command === 'account') {
      const action = values[0];
      if (action === 'add') {
        const [, name, type = 'CORRENTE', initialBalance = '0'] = values;
        if (!name) throw new Error('Uso: account add "Nome da conta" [TIPO] [SALDO]');
        const account = await request('POST', '/api/v1/accounts', {
          name,
          type,
          initialBalance: numberValue(initialBalance, 'Saldo inicial'),
        });
        stdout.write(renderSuccess(`Conta #${account.id} criada: ${account.name} (${formatBRL(account.balance)})`) + '\r\n');
        return;
      }
      if (action === 'delete') {
        const id = Number(values[1]);
        if (!Number.isInteger(id) || id < 1) throw new Error('Uso: account delete <id>');
        await request('DELETE', `/api/v1/accounts/${id}`);
        stdout.write(renderSuccess(`Conta #${id} excluida.`) + '\r\n');
        return;
      }
    }

    if (command === 'transaction') {
      const action = values[0];
      if (action === 'add') {
        const [, type, accountId, category, description, amount, date] = values;
        if (!type || !accountId || !category || !description || !amount) {
          throw new Error('Uso: transaction add <RECEITA|DESPESA> <conta> <categoria> "descricao" <valor> [data]');
        }
        const transaction = await request('POST', '/api/v1/transactions', {
          type,
          accountId: Number(accountId),
          category,
          description,
          amount: numberValue(amount, 'Valor'),
          date,
        });
        stdout.write(renderSuccess(`Lancamento #${transaction.id} salvo: ${formatBRL(transaction.amount)}`) + '\r\n');
        return;
      }
      if (action === 'delete') {
        const id = Number(values[1]);
        if (!Number.isInteger(id) || id < 1) throw new Error('Uso: transaction delete <id>');
        await request('DELETE', `/api/v1/transactions/${id}`);
        stdout.write(renderSuccess(`Lancamento #${id} excluido.`) + '\r\n');
        return;
      }
    }

    if (command === 'budget' && values[0] === 'set') {
      const category = values[1];
      if (!category || values[2] === undefined) throw new Error('Uso: budget set <categoria> <limite>');
      const budget = await request('POST', '/api/v1/budgets', {
        category,
        limitAmount: numberValue(values[2], 'Limite'),
      });
      stdout.write(renderSuccess(`Teto de ${budget.category} definido em ${formatBRL(budget.limitAmount)}.`) + '\r\n');
      return;
    }

    throw new Error(`Comando desconhecido: ${command}. Execute --simple help.`);
  } catch (error) {
    stdout.write(renderError(error instanceof Error ? error.message : String(error)) + '\r\n');
    process.exitCode = 1;
  }
}
