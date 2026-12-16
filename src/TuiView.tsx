import { FormEvent, useEffect, useState } from 'react';
import {
  AccountType,
  AuthSession,
  DashboardDto,
  finApi,
  formatBRL,
  TransactionType,
} from './api';

interface TuiViewProps {
  session: AuthSession | null;
  dashboard: DashboardDto | null;
  statusMsg: string;
  onSessionChange: (session: AuthSession | null) => void;
  onRefresh: () => Promise<void>;
  onStatus: (msg: string) => void;
  onSwitchToShell: () => void;
}

type TabIdx = 0 | 1 | 2 | 3;

function renderAsciiBar(ratio: number, width = 28): string {
  const clamped = Math.max(0, Math.min(1, ratio));
  const filled = Math.round(clamped * width);
  return '█'.repeat(filled) + '░'.repeat(width - filled);
}

export function TuiView({
  session,
  dashboard,
  statusMsg,
  onSessionChange,
  onRefresh,
  onStatus,
  onSwitchToShell,
}: TuiViewProps) {
  const [registerMode, setRegisterMode] = useState(false);
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [authPending, setAuthPending] = useState(false);

  const [activeTab, setActiveTab] = useState<TabIdx>(0);
  const [selectedTxIdx, setSelectedTxIdx] = useState(0);

  const [txType, setTxType] = useState<TransactionType>('DESPESA');
  const [txAccountId, setTxAccountId] = useState<number>(0);
  const [txCategory, setTxCategory] = useState('');
  const [txDesc, setTxDesc] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('CORRENTE');
  const [accBalance, setAccBalance] = useState('0');
  const [budgetCat, setBudgetCat] = useState('');
  const [budgetLimit, setBudgetLimit] = useState('');

  useEffect(() => {
    if (dashboard && dashboard.accounts.length > 0) {
      if (!dashboard.accounts.some((a) => a.id === txAccountId)) {
        setTxAccountId(dashboard.accounts[0].id);
      }
    }
  }, [dashboard, txAccountId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F10') {
        e.preventDefault();
        onSwitchToShell();
        return;
      }

      if (!session) {
        if (e.key === 'F2') {
          e.preventDefault();
          setRegisterMode((prev) => {
            const next = !prev;
            onStatus(next ? 'Modo Cadastro ativo' : 'Modo Login ativo');
            return next;
          });
        }
        return;
      }

      if (e.key === 'F1') {
        e.preventDefault();
        setActiveTab(0);
      } else if (e.key === 'F2') {
        e.preventDefault();
        setActiveTab(1);
      } else if (e.key === 'F3') {
        e.preventDefault();
        setActiveTab(2);
      } else if (e.key === 'F4') {
        e.preventDefault();
        setActiveTab(3);
      } else if (e.key === 'F5') {
        e.preventDefault();
        void onRefresh();
      } else if (e.key === 'F6' && activeTab === 2) {
        e.preventDefault();
        setTxType((prev) => (prev === 'DESPESA' ? 'RECEITA' : 'DESPESA'));
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onSwitchToShell();
      } else if (activeTab === 1 && dashboard && dashboard.recentTransactions.length > 0) {
        const len = dashboard.recentTransactions.length;
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedTxIdx((prev) => Math.min(len - 1, prev + 1));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedTxIdx((prev) => Math.max(0, prev - 1));
        } else if (e.key === 'Delete') {
          const target = dashboard.recentTransactions[selectedTxIdx];
          if (target) {
            e.preventDefault();
            void handleDeleteTx(target.id);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthPending(true);
    try {
      const res = registerMode
        ? await finApi.register(authName, authEmail, authPass)
        : await finApi.login(authEmail, authPass);
      onSessionChange(res);
      onStatus('Conectado com sucesso!');
    } catch (err) {
      onStatus(`Erro: ${err instanceof Error ? err.message : 'Falha na autenticação'}`);
    } finally {
      setAuthPending(false);
    }
  }

  async function handleCreateTx(e: FormEvent) {
    e.preventDefault();
    if (!session || !txAccountId) return;
    const val = Number(txAmount.replace(',', '.').trim());
    if (!Number.isFinite(val) || val <= 0) {
      onStatus('Erro: Informe um valor válido maior que zero.');
      return;
    }
    try {
      await finApi.createTransaction(session.token, {
        accountId: txAccountId,
        type: txType,
        category: txCategory,
        description: txDesc,
        amount: val,
        date: txDate,
      });
      setTxCategory('');
      setTxDesc('');
      setTxAmount('');
      await onRefresh();
      setActiveTab(0);
      onStatus('Lançamento salvo!');
    } catch (err) {
      onStatus(`Erro: ${err instanceof Error ? err.message : 'Falha ao salvar'}`);
    }
  }

  async function handleDeleteTx(id: number) {
    if (!session) return;
    try {
      await finApi.deleteTransaction(session.token, id);
      setSelectedTxIdx((prev) => Math.max(0, prev - 1));
      await onRefresh();
      onStatus(`Lançamento #${id} excluído.`);
    } catch (err) {
      onStatus(`Erro: ${err instanceof Error ? err.message : 'Falha ao excluir'}`);
    }
  }

  async function handleCreateAccount(e: FormEvent) {
    e.preventDefault();
    if (!session || !accName.trim()) return;
    const bal = Number(accBalance.replace(',', '.').trim() || '0');
    try {
      await finApi.createAccount(session.token, {
        name: accName,
        type: accType,
        initialBalance: Number.isFinite(bal) ? bal : 0,
      });
      setAccName('');
      setAccBalance('0');
      await onRefresh();
      onStatus('Conta criada!');
    } catch (err) {
      onStatus(`Erro: ${err instanceof Error ? err.message : 'Falha ao criar conta'}`);
    }
  }

  async function handleSaveBudget(e: FormEvent) {
    e.preventDefault();
    if (!session || !budgetCat.trim()) return;
    const limit = Number(budgetLimit.replace(',', '.').trim());
    if (!Number.isFinite(limit) || limit <= 0) {
      onStatus('Erro: Informe um teto válido (> 0).');
      return;
    }
    try {
      await finApi.upsertBudget(session.token, {
        category: budgetCat,
        limitAmount: limit,
      });
      setBudgetCat('');
      setBudgetLimit('');
      await onRefresh();
      onStatus('Teto de orçamento salvo!');
    } catch (err) {
      onStatus(`Erro: ${err instanceof Error ? err.message : 'Falha ao salvar teto'}`);
    }
  }

  if (!session) {
    return (
      <div className="min-h-screen flex flex-col justify-between p-4 md:p-6 max-w-4xl mx-auto">
        <div />
        <fieldset className="border border-cyan-500/50 rounded-md px-5 py-5 bg-[#090e17]">
          <legend className="px-2 text-xs text-cyan-400 font-semibold">
            FinTerm • Acesso HTTPS/TLS
          </legend>

          <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm font-bold text-cyan-300">
                {registerMode ? 'Criar Nova Conta' : 'Entrar na Sua Conta'}
              </span>
              <button
                type="button"
                onClick={() => setRegisterMode((prev) => !prev)}
                className="text-xs text-slate-300 hover:text-cyan-300 cursor-pointer"
              >
                [F2] Alternar para {registerMode ? 'Login' : 'Cadastro'}
              </button>
            </div>

            {registerMode && (
              <div className="flex items-center gap-3 border border-slate-700 rounded px-3 py-2 bg-[#06090f]">
                <label htmlFor="tui-name" className="text-xs text-cyan-400 w-16 shrink-0">
                  Nome:
                </label>
                <input
                  id="tui-name"
                  type="text"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="Seu nome"
                  required
                  className="w-full bg-transparent text-sm text-slate-100 focus:outline-none placeholder:text-slate-600"
                />
              </div>
            )}

            <div className="flex items-center gap-3 border border-slate-700 rounded px-3 py-2 bg-[#06090f]">
              <label htmlFor="tui-email" className="text-xs text-cyan-400 w-16 shrink-0">
                E-mail:
              </label>
              <input
                id="tui-email"
                type="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="voce@email.com"
                required
                className="w-full bg-transparent text-sm text-slate-100 focus:outline-none placeholder:text-slate-600"
              />
            </div>

            <div className="flex items-center gap-3 border border-slate-700 rounded px-3 py-2 bg-[#06090f]">
              <label htmlFor="tui-pass" className="text-xs text-cyan-400 w-16 shrink-0">
                Senha:
              </label>
              <input
                id="tui-pass"
                type="password"
                value={authPass}
                onChange={(e) => setAuthPass(e.target.value)}
                placeholder="••••••"
                required
                className="w-full bg-transparent text-sm text-slate-100 focus:outline-none placeholder:text-slate-600"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="submit"
                disabled={authPending}
                className="px-4 py-1.5 text-xs font-semibold border border-cyan-500/70 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 rounded cursor-pointer"
              >
                {authPending ? 'Conectando...' : '[Enter] Confirmar'}
              </button>
              <button
                type="button"
                onClick={onSwitchToShell}
                className="text-xs text-slate-400 hover:text-cyan-300 cursor-pointer"
              >
                [F10] Abrir Terminal Shell / Conectar Estação Externa
              </button>
            </div>
          </form>
        </fieldset>

        <div className="border border-slate-800 rounded px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2 bg-[#090e17]">
          <span className="text-amber-300">{statusMsg}</span>
          <span className="text-slate-500">
            [Tab] Campos  [Enter] Confirmar  [F2] Login/Cadastro  [F10] Shell
          </span>
        </div>
      </div>
    );
  }

  const ratio =
    dashboard && dashboard.monthIncome > 0
      ? Math.min(1, dashboard.monthExpense / dashboard.monthIncome)
      : dashboard && dashboard.monthExpense > 0
        ? 1
        : 0;
  const pct =
    dashboard && dashboard.monthIncome > 0
      ? (dashboard.monthExpense / dashboard.monthIncome) * 100
      : dashboard && dashboard.monthExpense > 0
        ? 100
        : 0;

  return (
    <div className="min-h-screen flex flex-col justify-between p-3 md:p-5 max-w-6xl mx-auto gap-3">
      <div className="space-y-3">
        {/* TUI Header Box */}
        <fieldset className="border border-cyan-500/50 rounded-md px-4 py-2.5 bg-[#090e17]">
          <legend className="px-2 text-xs text-cyan-400 font-semibold w-auto">
            FinTerm ── {session.name} ── [● HTTPS/TLS]
          </legend>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {(
                [
                  [0, '[F1] Visão Geral'],
                  [1, '[F2] Lançamentos'],
                  [2, '[F3] + Novo'],
                  [3, '[F4] Contas'],
                ] as const
              ).map(([idx, label]) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveTab(idx)}
                  className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                    activeTab === idx
                      ? 'bg-cyan-400 text-slate-950 font-bold'
                      : 'text-slate-300 hover:text-cyan-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => void onRefresh()}
                className="text-slate-400 hover:text-cyan-300 cursor-pointer"
              >
                [F5] Atualizar
              </button>
              <button
                type="button"
                onClick={onSwitchToShell}
                className="text-slate-400 hover:text-cyan-300 cursor-pointer"
              >
                [F10] Terminal Shell
              </button>
              <button
                type="button"
                onClick={() => onSessionChange(null)}
                className="text-red-400 hover:text-red-300 cursor-pointer"
              >
                [Sair]
              </button>
            </div>
          </div>
        </fieldset>

        {!dashboard ? (
          <fieldset className="border border-slate-700 rounded-md px-4 py-6 bg-[#090e17]">
            <legend className="px-2 text-xs text-cyan-400">Carregando</legend>
            <p className="text-xs text-cyan-300">Sincronizando dados com servidor...</p>
          </fieldset>
        ) : activeTab === 0 ? (
          <div className="space-y-3">
            {/* 3 KPI Boxes */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <fieldset className="border border-slate-700 rounded-md px-4 py-3 bg-[#090e17]">
                <legend className="px-2 text-xs text-slate-300">Saldo Total</legend>
                <div className="text-lg font-bold text-cyan-300 tabular-nums">
                  {formatBRL(dashboard.totalBalance)}
                </div>
              </fieldset>
              <fieldset className="border border-slate-700 rounded-md px-4 py-3 bg-[#090e17]">
                <legend className="px-2 text-xs text-slate-300">Entradas (Mês)</legend>
                <div className="text-lg font-bold text-emerald-400 tabular-nums">
                  + {formatBRL(dashboard.monthIncome)}
                </div>
              </fieldset>
              <fieldset className="border border-slate-700 rounded-md px-4 py-3 bg-[#090e17]">
                <legend className="px-2 text-xs text-slate-300">Saídas (Mês)</legend>
                <div className="text-lg font-bold text-red-400 tabular-nums">
                  - {formatBRL(dashboard.monthExpense)}
                </div>
              </fieldset>
            </div>

            {/* Budget Health ASCII Gauge */}
            <fieldset className="border border-slate-700 rounded-md px-4 py-3 bg-[#090e17] space-y-2">
              <legend className="px-2 text-xs text-slate-300">Saúde do Orçamento</legend>
              <div className="text-xs flex flex-wrap items-center gap-3 tabular-nums">
                <span className="text-slate-300">
                  Gastos / Entradas ({pct.toFixed(1)}%)
                </span>
                <span className={pct > 85 ? 'text-red-400' : 'text-emerald-400'}>
                  [{renderAsciiBar(ratio, 26)}]
                </span>
              </div>
              {dashboard.expensesByCategory.length > 0 && (
                <div className="pt-1 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                  {dashboard.expensesByCategory.map((c) => (
                    <div key={c.category} className="flex justify-between gap-2 tabular-nums">
                      <span className="text-slate-400 truncate">{c.category}</span>
                      <span
                        className={
                          c.limit !== null && c.total > c.limit
                            ? 'text-red-400 font-semibold'
                            : 'text-slate-200'
                        }
                      >
                        {formatBRL(c.total)}
                        {c.limit !== null ? ` / ${formatBRL(c.limit)}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </fieldset>

            {/* Recent Transactions ASCII Table */}
            <fieldset className="border border-slate-700 rounded-md px-4 py-3 bg-[#090e17]">
              <legend className="px-2 text-xs text-slate-300">Últimos Lançamentos</legend>
              {dashboard.recentTransactions.length === 0 ? (
                <p className="text-xs text-slate-400 py-3">
                  Nenhum lançamento encontrado. Pressione [F3] para registrar o primeiro.
                </p>
              ) : (
                <div className="overflow-x-auto text-xs">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-1.5 pr-3">Data</th>
                        <th className="py-1.5 px-3 border-l border-slate-800">Tipo</th>
                        <th className="py-1.5 px-3 border-l border-slate-800">Categoria</th>
                        <th className="py-1.5 px-3 border-l border-slate-800">Descrição</th>
                        <th className="py-1.5 pl-3 border-l border-slate-800 text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {dashboard.recentTransactions.slice(0, 8).map((tx) => (
                        <tr key={tx.id}>
                          <td className="py-1.5 pr-3 tabular-nums text-slate-300 whitespace-nowrap">
                            {tx.date}
                          </td>
                          <td
                            className={`py-1.5 px-3 border-l border-slate-800 whitespace-nowrap ${
                              tx.type === 'RECEITA' ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {tx.type}
                          </td>
                          <td className="py-1.5 px-3 border-l border-slate-800 text-slate-300 whitespace-nowrap">
                            {tx.category}
                          </td>
                          <td className="py-1.5 px-3 border-l border-slate-800 text-slate-200 max-w-xs truncate">
                            {tx.description}
                          </td>
                          <td
                            className={`py-1.5 pl-3 border-l border-slate-800 text-right tabular-nums whitespace-nowrap ${
                              tx.type === 'RECEITA' ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {tx.type === 'RECEITA' ? '+ ' : '- '}
                            {formatBRL(tx.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </fieldset>
          </div>
        ) : activeTab === 1 ? (
          <fieldset className="border border-slate-700 rounded-md px-4 py-3 bg-[#090e17]">
            <legend className="px-2 text-xs text-slate-300">
              Todos os Lançamentos Recentes
            </legend>
            {dashboard.recentTransactions.length === 0 ? (
              <p className="text-xs text-slate-400 py-3">
                Nenhum lançamento registrado.
              </p>
            ) : (
              <div className="overflow-x-auto text-xs space-y-2">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-1.5 pr-2">#</th>
                      <th className="py-1.5 px-2">Data</th>
                      <th className="py-1.5 px-2 border-l border-slate-800">Tipo</th>
                      <th className="py-1.5 px-2 border-l border-slate-800">Conta</th>
                      <th className="py-1.5 px-2 border-l border-slate-800">Categoria</th>
                      <th className="py-1.5 px-2 border-l border-slate-800">Descrição</th>
                      <th className="py-1.5 px-2 border-l border-slate-800 text-right">Valor</th>
                      <th className="py-1.5 pl-2 border-l border-slate-800 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {dashboard.recentTransactions.map((tx, idx) => {
                      const selected = idx === selectedTxIdx;
                      return (
                        <tr
                          key={tx.id}
                          onClick={() => setSelectedTxIdx(idx)}
                          className={`cursor-pointer ${
                            selected ? 'bg-cyan-500/10' : 'hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-1.5 pr-2 text-cyan-400 font-bold">
                            {selected ? '>' : ' '}
                          </td>
                          <td className="py-1.5 px-2 tabular-nums whitespace-nowrap">
                            {tx.date}
                          </td>
                          <td
                            className={`py-1.5 px-2 border-l border-slate-800 whitespace-nowrap ${
                              tx.type === 'RECEITA' ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {tx.type}
                          </td>
                          <td className="py-1.5 px-2 border-l border-slate-800 whitespace-nowrap">
                            {tx.accountName}
                          </td>
                          <td className="py-1.5 px-2 border-l border-slate-800 whitespace-nowrap">
                            {tx.category}
                          </td>
                          <td className="py-1.5 px-2 border-l border-slate-800 max-w-xs truncate">
                            {tx.description}
                          </td>
                          <td
                            className={`py-1.5 px-2 border-l border-slate-800 text-right tabular-nums whitespace-nowrap ${
                              tx.type === 'RECEITA' ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {formatBRL(tx.amount)}
                          </td>
                          <td className="py-1.5 pl-2 border-l border-slate-800 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                void handleDeleteTx(tx.id);
                              }}
                              className="text-red-400 hover:text-red-300 cursor-pointer"
                            >
                              [Del]
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="text-slate-500">
                  [↑/↓] Selecionar linha · [Del] Excluir lançamento selecionado
                </p>
              </div>
            )}
          </fieldset>
        ) : activeTab === 2 ? (
          <fieldset className="border border-slate-700 rounded-md px-5 py-4 bg-[#090e17] max-w-2xl">
            <legend className="px-2 text-xs text-slate-300">Novo Lançamento</legend>
            <form onSubmit={(e) => void handleCreateTx(e)} className="space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span>
                  Tipo atual:{' '}
                  <strong
                    className={
                      txType === 'RECEITA' ? 'text-emerald-400' : 'text-red-400'
                    }
                  >
                    {txType}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setTxType((prev) => (prev === 'DESPESA' ? 'RECEITA' : 'DESPESA'))
                  }
                  className="text-cyan-400 hover:text-cyan-300 cursor-pointer"
                >
                  [F6] Alternar DESPESA / RECEITA
                </button>
              </div>

              <div className="flex items-center gap-3 border border-slate-700 rounded px-3 py-2 bg-[#06090f]">
                <label htmlFor="tui-tx-acc" className="text-cyan-400 w-24 shrink-0">
                  Conta:
                </label>
                <select
                  id="tui-tx-acc"
                  value={txAccountId}
                  onChange={(e) => setTxAccountId(Number(e.target.value))}
                  className="w-full bg-[#06090f] text-slate-100 focus:outline-none"
                >
                  {dashboard.accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      #{acc.id} {acc.name} ({formatBRL(acc.balance)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-3 border border-slate-700 rounded px-3 py-2 bg-[#06090f]">
                <label htmlFor="tui-tx-cat" className="text-cyan-400 w-24 shrink-0">
                  Categoria:
                </label>
                <input
                  id="tui-tx-cat"
                  type="text"
                  value={txCategory}
                  onChange={(e) => setTxCategory(e.target.value)}
                  placeholder="Ex: Alimentação, Salário"
                  required
                  className="w-full bg-transparent text-slate-100 focus:outline-none placeholder:text-slate-600"
                />
              </div>

              <div className="flex items-center gap-3 border border-slate-700 rounded px-3 py-2 bg-[#06090f]">
                <label htmlFor="tui-tx-desc" className="text-cyan-400 w-24 shrink-0">
                  Descrição:
                </label>
                <input
                  id="tui-tx-desc"
                  type="text"
                  value={txDesc}
                  onChange={(e) => setTxDesc(e.target.value)}
                  placeholder="Ex: Supermercado"
                  required
                  className="w-full bg-transparent text-slate-100 focus:outline-none placeholder:text-slate-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center gap-3 border border-slate-700 rounded px-3 py-2 bg-[#06090f]">
                  <label htmlFor="tui-tx-amt" className="text-cyan-400 w-20 shrink-0">
                    Valor:
                  </label>
                  <input
                    id="tui-tx-amt"
                    type="text"
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    placeholder="150.50"
                    required
                    className="w-full bg-transparent text-slate-100 tabular-nums focus:outline-none placeholder:text-slate-600"
                  />
                </div>

                <div className="flex items-center gap-3 border border-slate-700 rounded px-3 py-2 bg-[#06090f]">
                  <label htmlFor="tui-tx-date" className="text-cyan-400 w-16 shrink-0">
                    Data:
                  </label>
                  <input
                    id="tui-tx-date"
                    type="date"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    required
                    className="w-full bg-transparent text-slate-100 tabular-nums focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="px-4 py-1.5 font-semibold border border-cyan-500/70 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 rounded cursor-pointer"
              >
                [Enter] Salvar Lançamento
              </button>
            </form>
          </fieldset>
        ) : (
          <div className="space-y-3">
            <fieldset className="border border-slate-700 rounded-md px-4 py-3 bg-[#090e17]">
              <legend className="px-2 text-xs text-slate-300">Suas Contas</legend>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-1.5 pr-3">ID</th>
                    <th className="py-1.5 px-3 border-l border-slate-800">Nome da Conta</th>
                    <th className="py-1.5 px-3 border-l border-slate-800">Tipo</th>
                    <th className="py-1.5 pl-3 border-l border-slate-800 text-right">Saldo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {dashboard.accounts.map((acc) => (
                    <tr key={acc.id}>
                      <td className="py-1.5 pr-3 tabular-nums text-slate-400">#{acc.id}</td>
                      <td className="py-1.5 px-3 border-l border-slate-800 text-slate-100">
                        {acc.name}
                      </td>
                      <td className="py-1.5 px-3 border-l border-slate-800 text-slate-300">
                        {acc.type}
                      </td>
                      <td className="py-1.5 pl-3 border-l border-slate-800 text-right tabular-nums text-cyan-300">
                        {formatBRL(acc.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </fieldset>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <fieldset className="border border-slate-700 rounded-md px-4 py-3 bg-[#090e17]">
                <legend className="px-2 text-slate-300">Adicionar Nova Conta</legend>
                <form onSubmit={(e) => void handleCreateAccount(e)} className="space-y-2.5">
                  <div className="flex items-center gap-2 border border-slate-700 rounded px-2.5 py-1.5 bg-[#06090f]">
                    <label htmlFor="tui-acc-name" className="text-cyan-400 w-20 shrink-0">
                      Nome:
                    </label>
                    <input
                      id="tui-acc-name"
                      type="text"
                      value={accName}
                      onChange={(e) => setAccName(e.target.value)}
                      placeholder="Ex: Nubank, Reserva"
                      required
                      className="w-full bg-transparent text-slate-100 focus:outline-none placeholder:text-slate-600"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={accType}
                      onChange={(e) => setAccType(e.target.value as AccountType)}
                      className="border border-slate-700 rounded px-2.5 py-1.5 bg-[#06090f] text-slate-100 focus:outline-none"
                    >
                      <option value="CORRENTE">CORRENTE</option>
                      <option value="POUPANCA">POUPANCA</option>
                      <option value="INVESTIMENTO">INVESTIMENTO</option>
                      <option value="CARTEIRA">CARTEIRA</option>
                    </select>
                    <input
                      type="text"
                      value={accBalance}
                      onChange={(e) => setAccBalance(e.target.value)}
                      placeholder="Saldo inicial"
                      className="border border-slate-700 rounded px-2.5 py-1.5 bg-[#06090f] text-slate-100 tabular-nums focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-3 py-1.5 font-semibold border border-cyan-500/70 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 rounded cursor-pointer"
                  >
                    [Enter] Criar Conta
                  </button>
                </form>
              </fieldset>

              <fieldset className="border border-slate-700 rounded-md px-4 py-3 bg-[#090e17]">
                <legend className="px-2 text-slate-300">Teto de Gastos por Categoria</legend>
                <form onSubmit={(e) => void handleSaveBudget(e)} className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={budgetCat}
                      onChange={(e) => setBudgetCat(e.target.value)}
                      placeholder="Categoria"
                      required
                      className="border border-slate-700 rounded px-2.5 py-1.5 bg-[#06090f] text-slate-100 focus:outline-none placeholder:text-slate-600"
                    />
                    <input
                      type="text"
                      value={budgetLimit}
                      onChange={(e) => setBudgetLimit(e.target.value)}
                      placeholder="Teto (R$)"
                      required
                      className="border border-slate-700 rounded px-2.5 py-1.5 bg-[#06090f] text-slate-100 tabular-nums focus:outline-none placeholder:text-slate-600"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-3 py-1.5 font-semibold border border-cyan-500/70 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 rounded cursor-pointer"
                  >
                    [Enter] Definir Teto
                  </button>
                </form>
              </fieldset>
            </div>
          </div>
        )}
      </div>

      {/* TUI Footer */}
      <div className="border border-slate-800 rounded px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2 bg-[#090e17]">
        <span className="text-amber-300">{statusMsg}</span>
        <span className="text-slate-500">
          [Tab] Navegar  [F1-F4] Abas  [F5] Atualizar  [F10] Terminal Shell
        </span>
      </div>
    </div>
  );
}
