import type { TLSSocket } from 'node:tls';
import type { DashboardDto } from '../server/types.ts';
import {
  formatBRL,
  renderAccounts,
  renderBudgets,
  renderDashboard,
  renderError,
  renderHelp,
  renderSuccess,
  renderTransactions,
} from '../cli/format.mjs';

const MAX_LINE_BYTES = 8 * 1024;
const MAX_BUFFER_BYTES = 32 * 1024;

type Session = {
  token: string;
  name: string;
  email: string;
};

type CommandResult = {
  output: string;
  close?: boolean;
};

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escaped = false;
  let tokenStarted = false;

  for (const character of input.trim()) {
    if (escaped) {
      current += character;
      escaped = false;
      tokenStarted = true;
      continue;
    }

    if (character === '\\' && quote) {
      escaped = true;
      continue;
    }

    if (quote) {
      if (character === quote) quote = null;
      else current += character;
      tokenStarted = true;
      continue;
    }

    if (character === '"' || character === "'") {
      quote = character;
      tokenStarted = true;
      continue;
    }

    if (/\s/.test(character)) {
      if (tokenStarted) {
        tokens.push(current);
        current = '';
        tokenStarted = false;
      }
      continue;
    }

    current += character;
    tokenStarted = true;
  }

  if (escaped || quote) throw new Error('Aspas ou escape sem fechamento.');
  if (tokenStarted) tokens.push(current);
  return tokens;
}

function parseAmount(value: string, label: string): number {
  const amount = Number(value.replace(',', '.'));
  if (!Number.isFinite(amount)) throw new Error(`${label} invalido.`);
  return amount;
}

function parseId(value: string, label: string): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`${label} invalido.`);
  return id;
}

function parseLimit(value: string | undefined): number {
  if (value === undefined) return 20;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new Error('O limite deve ser um numero inteiro entre 1 e 50.');
  }
  return limit;
}

function cleanError(error: unknown): string {
  return error instanceof Error ? error.message : 'Falha ao executar o comando.';
}

export function attachOpenSslShell(socket: TLSSocket, apiBaseUrl: string): void {
  let inputBuffer = '';
  let session: Session | null = null;
  let commandQueue = Promise.resolve();

  const send = (content: string) => {
    if (socket.destroyed) return;
    const terminalOutput = content.replace(/\r?\n/g, '\r\n');
    socket.write(`${terminalOutput}\r\n\r\n${PROMPT}`);
  };

  const closeShell = (message: string) => {
    if (socket.destroyed) return;
    socket.end(`${CLEAR_SCREEN}${message}\r\n`);
  };

  const request = async <T>(
    method: string,
    route: string,
    body?: unknown,
  ): Promise<T> => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (session?.token) headers.Authorization = `Bearer ${session.token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const response = await fetch(new URL(route, apiBaseUrl), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (response.status === 204) return null as T;
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) {
      throw new Error(typeof payload.error === 'string' ? payload.error : `HTTP ${response.status}`);
    }
    return payload as T;
  };

  const requireSession = () => {
    if (!session?.token) throw new Error('Voce precisa entrar primeiro. Use: login <email> <senha>');
    return session;
  };

  const execute = async (line: string): Promise<CommandResult> => {
    let parts: string[];
    try {
      parts = tokenize(line);
    } catch (error) {
      return { output: renderError(cleanError(error)) };
    }

    const [command = '', ...args] = parts;
    const normalized = command.toLowerCase();

    if (!normalized) return { output: '' };
    if (normalized === 'help' || normalized === '?') {
      return { output: renderHelp() };
    }
    if (normalized === 'quit' || normalized === 'exit' || normalized === 'sair') {
      return { output: renderSuccess('Conexao encerrada.'), close: true };
    }

    try {
      if (normalized === 'login') {
        const [email, password] = args;
        if (!email || !password || args.length !== 2) {
          throw new Error('Uso: login <email> <senha>');
        }
        const result = await request<Session>('POST', '/api/v1/auth/login', { email, password });
        session = result;
        return { output: renderSuccess(`Conectado como ${result.name} (${result.email}).`) };
      }

      if (normalized === 'register') {
        const [name, email, password] = args;
        if (!name || !email || !password || args.length !== 3) {
          throw new Error('Uso: register "Nome completo" <email> <senha>');
        }
        const result = await request<Session>('POST', '/api/v1/auth/register', { name, email, password });
        session = result;
        return { output: renderSuccess(`Conta criada e conectado como ${result.name}.`) };
      }

      if (normalized === 'logout') {
        session = null;
        return { output: renderSuccess('Sessao encerrada.') };
      }

      if (normalized === 'dashboard' || normalized === 'summary') {
        requireSession();
        const dashboard = await request<DashboardDto>('GET', '/api/v1/dashboard');
        return { output: renderDashboard(dashboard, session?.name || '') };
      }

      if (normalized === 'accounts') {
        requireSession();
        const dashboard = await request<DashboardDto>('GET', '/api/v1/dashboard');
        return { output: renderAccounts(dashboard.accounts) };
      }

      if (normalized === 'transactions') {
        requireSession();
        const limit = parseLimit(args[0]);
        const dashboard = await request<DashboardDto>('GET', '/api/v1/dashboard');
        return { output: renderTransactions(dashboard.recentTransactions.slice(0, limit)) };
      }

      if (normalized === 'budgets') {
        requireSession();
        const dashboard = await request<DashboardDto>('GET', '/api/v1/dashboard');
        return { output: renderBudgets(dashboard) };
      }

      if (normalized === 'account' && args[0]?.toLowerCase() === 'add') {
        requireSession();
        const [, name, type = 'CORRENTE', initialBalance = '0'] = args;
        if (!name) throw new Error('Uso: account add "Nome da conta" [TIPO] [SALDO]');
        const account = await request<{ id: number; name: string; balance: number }>(
          'POST',
          '/api/v1/accounts',
          { name, type: type.toUpperCase(), initialBalance: parseAmount(initialBalance, 'Saldo inicial') },
        );
        return { output: renderSuccess(`Conta #${account.id} criada: ${account.name} (${formatBRL(account.balance)}).`) };
      }

      if (normalized === 'account' && args[0]?.toLowerCase() === 'delete') {
        requireSession();
        const id = parseId(args[1] || '', 'ID da conta');
        await request('DELETE', `/api/v1/accounts/${id}`);
        return { output: renderSuccess(`Conta #${id} excluida.`) };
      }

      if (normalized === 'transaction' && args[0]?.toLowerCase() === 'add') {
        requireSession();
        const [, type, accountId, category, description, amount, date] = args;
        if (!type || !accountId || !category || !description || !amount || args.length > 7) {
          throw new Error('Uso: transaction add <DESPESA|RECEITA> <conta> <categoria> "descricao" <valor> [AAAA-MM-DD]');
        }
        const transaction = await request<{ id: number; amount: number }>('POST', '/api/v1/transactions', {
          type: type.toUpperCase(),
          accountId: parseId(accountId, 'ID da conta'),
          category,
          description,
          amount: parseAmount(amount, 'Valor'),
          date,
        });
        return { output: renderSuccess(`Lancamento #${transaction.id} salvo: ${formatBRL(transaction.amount)}.`) };
      }

      if (normalized === 'transaction' && args[0]?.toLowerCase() === 'delete') {
        requireSession();
        const id = parseId(args[1] || '', 'ID do lancamento');
        await request('DELETE', `/api/v1/transactions/${id}`);
        return { output: renderSuccess(`Lancamento #${id} excluido.`) };
      }

      if (normalized === 'budget' && args[0]?.toLowerCase() === 'set') {
        requireSession();
        const category = args[1];
        const amount = args[2];
        if (!category || amount === undefined || args.length !== 3) {
          throw new Error('Uso: budget set <categoria> <limite>');
        }
        const budget = await request<{ category: string; limitAmount: number }>(
          'POST',
          '/api/v1/budgets',
          { category, limitAmount: parseAmount(amount, 'Limite') },
        );
        return { output: renderSuccess(`Teto de ${budget.category} definido em ${formatBRL(budget.limitAmount)}.`) };
      }

      throw new Error(`Comando desconhecido: ${command}. Digite help.`);
    } catch (error) {
      return { output: renderError(cleanError(error)) };
    }
  };

  socket.write(`${CLEAR_SCREEN}${BANNER}`);

  socket.on('data', (chunk) => {
    inputBuffer += chunk.toString('utf8');
    if (Buffer.byteLength(inputBuffer, 'utf8') > MAX_BUFFER_BYTES) {
      closeShell(renderError('Entrada muito grande. Limite de 32 KB por sessao.'));
      return;
    }

    let newline = inputBuffer.indexOf('\n');
    while (newline >= 0) {
      const line = inputBuffer.slice(0, newline).replace(/\r$/, '');
      inputBuffer = inputBuffer.slice(newline + 1);
      newline = inputBuffer.indexOf('\n');

      if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) {
        socket.write(CLEAR_SCREEN);
        send(renderError('Comando muito longo. Limite de 8 KB.'));
        continue;
      }

      commandQueue = commandQueue.then(async () => {
        if (!line.trim()) {
          send('');
          return;
        }

        // Clear as soon as the submitted command starts processing. The user
        // sees a clean screen while API requests are running, then the result.
        if (!socket.destroyed) socket.write(CLEAR_SCREEN);

        const result = await execute(line);
        if (result.close) {
          closeShell(result.output);
          return;
        }
        send(result.output);
      }).catch(() => {
        if (!socket.destroyed) socket.write(CLEAR_SCREEN);
        send(renderError('Falha interna ao processar o comando.'));
      });
    }
  });

  socket.once('close', () => {
    session = null;
    inputBuffer = '';
  });
}

const CLEAR_SCREEN = '\x1b[2J\x1b[H';
const PROMPT = 'finterm> ';

const BANNER = [
  '\x1b[1;36mFINTERM | BASIC TLS MODE\x1b[0m',
  'Conexao segura via TLS / OpenSSL s_client',
  'Digite help para ver os comandos disponiveis.',
  '',
  PROMPT,
].join('\r\n');
