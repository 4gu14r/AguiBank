import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatBRL,
  renderAccounts,
  renderBudgets,
  renderDashboard,
  renderPanel,
  renderTable,
  renderTransactions,
} from '../cli/format.mjs';

const stripAnsi = (value) => value.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');

const sampleDashboard = {
  totalBalance: 12876.5,
  monthIncome: 7500,
  monthExpense: 2325.75,
  accounts: [
    { id: 1, name: 'Carteira Principal', type: 'CORRENTE', balance: 12876.5 },
  ],
  expensesByCategory: [
    { category: 'Moradia', total: 1200, limit: 1800 },
  ],
  budgets: [
    { id: 1, category: 'Moradia', limitAmount: 1800 },
  ],
  recentTransactions: [
    {
      id: 1,
      accountId: 1,
      accountName: 'Carteira Principal',
      type: 'DESPESA',
      category: 'Moradia',
      description: 'Aluguel mensal',
      amount: 1200,
      date: '2026-12-01',
    },
  ],
};

test('formatBRL prints Brazilian currency without locale-dependent control characters', () => {
  assert.equal(formatBRL(1234.5), 'R$ 1.234,50');
  assert.equal(formatBRL(-12), '-R$ 12,00');
  assert.equal(formatBRL(Number.NaN), 'R$ 0,00');
});

test('responsive tables keep every visible line within the configured width', () => {
  const columns = [
    { title: 'ID', width: 5 },
    { title: 'Data', width: 12 },
    { title: 'Tipo', width: 9 },
    { title: 'Conta', width: 16 },
    { title: 'Categoria', width: 16 },
    { title: 'Descricao', width: 28 },
    { title: 'Valor', width: 15, align: 'right' },
  ];
  const rows = [
    [1, '2026-12-01', 'DESPESA', 'Carteira Principal', 'Moradia', 'Aluguel mensal', formatBRL(1200)],
    [2, '2026-12-02', 'RECEITA', 'Carteira Principal', 'Salario', 'Pagamento mensal', formatBRL(7500)],
  ];

  for (const width of [60, 80, 120]) {
    const output = renderTable(columns, rows, width);
    const visibleLines = output.split('\n').map(stripAnsi);
    const overflowingLines = visibleLines.filter((line) => line.length > width);
    assert.deepEqual(
      overflowingLines.map((line) => ({ width, length: line.length, line })),
      [],
      `Report output exceeded the configured width.`,
    );
    assert.ok(visibleLines.some((line) => line.includes('Aluguel')));
  }
});

test('dashboard, accounts, transactions, and budgets produce readable reports', () => {
  const dashboard = renderDashboard(sampleDashboard, 'Joao');
  const accounts = renderAccounts(sampleDashboard.accounts);
  const transactions = renderTransactions(sampleDashboard.recentTransactions);
  const budgets = renderBudgets(sampleDashboard);

  assert.match(dashboard, /RESUMO FINANCEIRO/);
  assert.match(dashboard, /R\$ 12\.876,50/);
  assert.match(dashboard, /Lancamentos recentes/);
  assert.match(accounts, /Carteira Principal/);
  assert.match(transactions, /Aluguel mensal/);
  assert.match(budgets, /Moradia/);
});

test('empty lists still render an explicit empty state', () => {
  assert.match(renderAccounts([]), /ID/);
  assert.match(renderTransactions([]), /ID/);
  assert.match(renderBudgets({ budgets: [], expensesByCategory: [] }), /Uso/);
});

test('panels safely clip long values and retain borders', () => {
  const output = renderPanel('Informacoes', ['x'.repeat(200)], 60);
  const lines = output.split('\n').map(stripAnsi);
  assert.ok(lines.every((line) => line.length <= 60));
  assert.ok(lines[0].startsWith('+-'));
  assert.ok(lines.at(-1).startsWith('+'));
});
