import { FormEvent, useEffect, useRef, useState } from 'react';
import { AuthSession, finApi, formatBRL } from './api';

interface ShellViewProps {
  session: AuthSession | null;
  onSessionChange: (session: AuthSession | null) => void;
  onRefresh: () => Promise<void>;
  onSwitchToTui: () => void;
}

interface TerminalLine {
  id: number;
  text: string;
  tone?: 'normal' | 'cyan' | 'green' | 'red' | 'yellow' | 'dim';
}

const TONE_CLASS: Record<NonNullable<TerminalLine['tone']>, string> = {
  normal: 'text-slate-200',
  cyan: 'text-cyan-300',
  green: 'text-emerald-400',
  red: 'text-red-400',
  yellow: 'text-amber-300',
  dim: 'text-slate-500',
};

function tokenizeCommand(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (const ch of input.trim()) {
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

export function ShellView({
  session,
  onSessionChange,
  onRefresh,
  onSwitchToTui,
}: ShellViewProps) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://localhost:3000';
  const [command, setCommand] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const nextId = useRef(1);
  const inputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const [lines, setLines] = useState<TerminalLine[]>(() => [
    {
      id: nextId.current++,
      text: 'FinTerm Shell v1.0 — 100% CLI via HTTPS',
      tone: 'cyan',
    },
    {
      id: nextId.current++,
      text: 'Digite "help" para comandos, "finterm" (ou [F10]) para abrir a TUI, ou "connect" para rodar no terminal da sua máquina.',
      tone: 'dim',
    },
    {
      id: nextId.current++,
      text: `Linux/macOS: curl -fsSL ${origin}/install.sh | bash`,
      tone: 'green',
    },
    {
      id: nextId.current++,
      text: `Windows PS:  irm ${origin}/install.ps1 | iex`,
      tone: 'green',
    },
    { id: nextId.current++, text: '', tone: 'normal' },
  ]);

  const appendLines = (entries: Array<{ text: string; tone?: TerminalLine['tone'] }>) => {
    setLines((prev) => [
      ...prev,
      ...entries.map((entry) => ({
        id: nextId.current++,
        text: entry.text,
        tone: entry.tone ?? 'normal',
      })),
    ]);
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [lines]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F10') {
        e.preventDefault();
        onSwitchToTui();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSwitchToTui]);

  const promptLabel = session ? `${session.email.split('@')[0]}@finterm:~$` : 'guest@finterm:~$';

  async function execute(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) return;

    setHistory((prev) => [trimmed, ...prev]);
    setHistIdx(-1);
    appendLines([{ text: `${promptLabel} ${trimmed}`, tone: 'cyan' }]);

    const tokens = tokenizeCommand(trimmed);
    const cmd = tokens[0]?.toLowerCase();

    try {
      if (cmd === 'clear' || cmd === 'cls') {
        setLines([]);
        return;
      }

      if (cmd === 'finterm' || cmd === 'tui') {
        onSwitchToTui();
        return;
      }

      if (cmd === 'help' || cmd === '?') {
        appendLines([
          { text: 'Comandos disponíveis:', tone: 'yellow' },
          { text: '  finterm | tui                                       Abrir interface TUI interativa' },
          { text: '  connect                                             Comandos para Linux/macOS/Windows Terminal' },
          { text: '  register <nome> <email> <senha>                     Criar usuário e carteira principal' },
          { text: '  login <email> <senha>                               Autenticar via JWT' },
          { text: '  saldo | dashboard                                   Resumo financeiro e últimos lançamentos' },
          { text: '  extrato                                             Tabela de lançamentos' },
          { text: '  contas                                              Listar contas' },
          { text: '  conta-add <nome> [CORRENTE|POUPANCA|INVESTIMENTO] [saldo]  Criar nova conta' },
          { text: '  novo <DESPESA|RECEITA> <contaId> <cat> "<desc>" <valor> [YYYY-MM-DD]' },
          { text: '  del <id>                                            Excluir lançamento' },
          { text: '  teto <categoria> <valor>                            Definir teto mensal' },
          { text: '  logout                                              Encerrar sessão' },
          { text: '  clear                                               Limpar terminal' },
        ]);
        return;
      }

      if (cmd === 'connect') {
        appendLines([
          { text: 'Acesse de qualquer terminal sem SSH (HTTPS direto):', tone: 'yellow' },
          { text: `  Linux / macOS:  curl -fsSL ${origin}/install.sh | bash`, tone: 'green' },
          { text: `  Windows (PS):   irm ${origin}/install.ps1 | iex`, tone: 'green' },
          { text: `  Manual (Node):  curl -sL ${origin}/finterm.mjs -o finterm.mjs && FINTERM_URL=${origin} node finterm.mjs`, tone: 'cyan' },
        ]);
        return;
      }

      if (cmd === 'register') {
        const [, name, email, password] = tokens;
        if (!name || !email || !password) {
          appendLines([{ text: 'Uso: register <nome> <email> <senha>', tone: 'red' }]);
          return;
        }
        const res = await finApi.register(name, email, password);
        onSessionChange(res);
        appendLines([
          { text: `Cadastro realizado: ${res.name} (${res.email})`, tone: 'green' },
          { text: 'Conta padrão "Carteira Principal" criada. Digite "finterm" ou "saldo".', tone: 'dim' },
        ]);
        return;
      }

      if (cmd === 'login') {
        const [, email, password] = tokens;
        if (!email || !password) {
          appendLines([{ text: 'Uso: login <email> <senha>', tone: 'red' }]);
          return;
        }
        const res = await finApi.login(email, password);
        onSessionChange(res);
        appendLines([{ text: `Autenticado como ${res.name} (${res.email})`, tone: 'green' }]);
        return;
      }

      if (cmd === 'logout') {
        onSessionChange(null);
        appendLines([{ text: 'Sessão encerrada.', tone: 'yellow' }]);
        return;
      }

      if (!session) {
        appendLines([
          { text: 'Não autenticado. Use: login <email> <senha>  ou  register <nome> <email> <senha>', tone: 'red' },
        ]);
        return;
      }

      if (cmd === 'saldo' || cmd === 'dashboard') {
        const d = await finApi.dashboard(session.token);
        appendLines([
          {
            text: `Saldo Total: ${formatBRL(d.totalBalance)}  |  Entradas: + ${formatBRL(d.monthIncome)}  |  Saídas: - ${formatBRL(d.monthExpense)}`,
            tone: 'green',
          },
          ...d.recentTransactions.slice(0, 8).map((tx) => ({
            text: `#${tx.id} | ${tx.date} | ${tx.type.padEnd(7)} | ${tx.accountName} | ${tx.category} | ${tx.description} | ${formatBRL(tx.amount)}`,
            tone: (tx.type === 'RECEITA' ? 'green' : 'red') as TerminalLine['tone'],
          })),
        ]);
        return;
      }

      if (cmd === 'extrato') {
        const d = await finApi.dashboard(session.token);
        if (d.recentTransactions.length === 0) {
          appendLines([{ text: 'Nenhum lançamento encontrado.', tone: 'dim' }]);
          return;
        }
        appendLines(
          d.recentTransactions.map((tx) => ({
            text: `#${tx.id} | ${tx.date} | ${tx.type.padEnd(7)} | ${tx.accountName} | ${tx.category} | ${tx.description} | ${formatBRL(tx.amount)}`,
            tone: (tx.type === 'RECEITA' ? 'green' : 'red') as TerminalLine['tone'],
          })),
        );
        return;
      }

      if (cmd === 'contas') {
        const d = await finApi.dashboard(session.token);
        appendLines(
          d.accounts.map((acc) => ({
            text: `#${acc.id} | ${acc.name} | ${acc.type} | ${formatBRL(acc.balance)}`,
            tone: 'cyan',
          })),
        );
        return;
      }

      if (cmd === 'conta-add') {
        const [, name, type = 'CORRENTE', initialBalance = '0'] = tokens;
        if (!name) {
          appendLines([{ text: 'Uso: conta-add <nome> [CORRENTE|POUPANCA|INVESTIMENTO|CARTEIRA] [saldo]', tone: 'red' }]);
          return;
        }
        const created = await finApi.createAccount(session.token, {
          name,
          type: type.toUpperCase() as 'CORRENTE' | 'POUPANCA' | 'INVESTIMENTO' | 'CARTEIRA',
          initialBalance: Number(initialBalance.replace(',', '.')) || 0,
        });
        await onRefresh();
        appendLines([{ text: `Conta #${created.id} criada: ${created.name} (${formatBRL(created.balance)})`, tone: 'green' }]);
        return;
      }

      if (cmd === 'novo') {
        const [, type, accountIdStr, category, description, amountStr, date] = tokens;
        if (!type || !accountIdStr || !category || !description || !amountStr) {
          appendLines([{ text: 'Uso: novo <DESPESA|RECEITA> <contaId> <categoria> "<descricao>" <valor> [YYYY-MM-DD]', tone: 'red' }]);
          return;
        }
        const tx = await finApi.createTransaction(session.token, {
          accountId: Number(accountIdStr),
          type: type.toUpperCase() === 'RECEITA' ? 'RECEITA' : 'DESPESA',
          category,
          description,
          amount: Number(amountStr.replace(',', '.')),
          date: date || new Date().toISOString().slice(0, 10),
        });
        await onRefresh();
        appendLines([{ text: `Lançamento #${tx.id} salvo: ${tx.type} ${formatBRL(tx.amount)} (${tx.category})`, tone: 'green' }]);
        return;
      }

      if (cmd === 'del') {
        const id = Number(tokens[1]);
        if (!Number.isFinite(id)) {
          appendLines([{ text: 'Uso: del <id>', tone: 'red' }]);
          return;
        }
        await finApi.deleteTransaction(session.token, id);
        await onRefresh();
        appendLines([{ text: `Lançamento #${id} excluído.`, tone: 'yellow' }]);
        return;
      }

      if (cmd === 'teto') {
        const [, category, limitStr] = tokens;
        if (!category || !limitStr) {
          appendLines([{ text: 'Uso: teto <categoria> <valor>', tone: 'red' }]);
          return;
        }
        const b = await finApi.upsertBudget(session.token, {
          category,
          limitAmount: Number(limitStr.replace(',', '.')),
        });
        await onRefresh();
        appendLines([{ text: `Teto definido: ${b.category} -> ${formatBRL(b.limitAmount)}`, tone: 'green' }]);
        return;
      }

      appendLines([{ text: `Comando não encontrado: ${cmd}. Digite "help".`, tone: 'red' }]);
    } catch (err) {
      appendLines([
        { text: `Erro: ${err instanceof Error ? err.message : 'Falha ao executar comando'}`, tone: 'red' },
      ]);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const val = command;
    setCommand('');
    void execute(val);
  }

  return (
    <div
      className="min-h-screen flex flex-col justify-between p-4 md:p-6 max-w-6xl mx-auto"
      onClick={() => inputRef.current?.focus()}
    >
      <div className="space-y-1 text-xs md:text-sm leading-relaxed">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-3 border-b border-slate-800 text-xs">
          <span className="text-cyan-400 font-semibold">
            FinTerm CLI Shell · HTTPS
          </span>
          <button
            type="button"
            onClick={onSwitchToTui}
            className="text-slate-300 hover:text-cyan-300 cursor-pointer"
          >
            [F10] Voltar para TUI Interativa
          </button>
        </div>

        {lines.map((line) => (
          <pre
            key={line.id}
            className={`whitespace-pre-wrap break-words font-mono ${TONE_CLASS[line.tone ?? 'normal']}`}
          >
            {line.text}
          </pre>
        ))}

        <form onSubmit={handleSubmit} className="flex items-center gap-2 pt-1">
          <span className="text-cyan-400 shrink-0 font-semibold">{promptLabel}</span>
          <input
            ref={inputRef}
            type="text"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' && history.length > 0) {
                e.preventDefault();
                const next = Math.min(history.length - 1, histIdx + 1);
                setHistIdx(next);
                setCommand(history[next]);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (histIdx <= 0) {
                  setHistIdx(-1);
                  setCommand('');
                } else {
                  const next = histIdx - 1;
                  setHistIdx(next);
                  setCommand(history[next]);
                }
              }
            }}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            placeholder='Digite um comando (ex: "help", "finterm", "connect")'
            className="w-full bg-transparent text-slate-100 focus:outline-none placeholder:text-slate-600 font-mono"
          />
        </form>
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
