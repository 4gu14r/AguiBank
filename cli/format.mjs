const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  gray: '\x1b[90m',
};

const color = (value, tone) => `${ANSI[tone] || ''}${value}${ANSI.reset}`;
const stripAnsi = (value) => String(value).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
const terminalText = (value) =>
  String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\x20-\x7E]/g, '?');

export function formatBRL(value) {
  const amount = Number(value);
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const sign = safeAmount < 0 ? '-' : '';
  const [whole, fraction] = Math.abs(safeAmount).toFixed(2).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}R$ ${grouped},${fraction}`;
}

export function terminalWidth(fallback = 80) {
  return Math.max(60, Math.min(180, process.stdout.columns || fallback));
}

function fit(value, width, align = 'left') {
  const text = terminalText(value);
  if (text.length > width) {
    const shortened = width > 1 ? `${text.slice(0, width - 1)}.` : text.slice(0, width);
    return align === 'right' ? shortened.padStart(width) : shortened.padEnd(width);
  }
  return align === 'right' ? text.padStart(width) : text.padEnd(width);
}

export function renderPanel(title, lines, width = terminalWidth(), tone = 'cyan') {
  const safeWidth = Math.max(40, width);
  const inner = safeWidth - 2;
  const heading = ` ${terminalText(title)} `;
  const top = `+-${heading}${'-'.repeat(Math.max(0, inner - heading.length - 1))}+`;
  const bottom = `+${'-'.repeat(inner)}+`;
  const body = lines.flatMap((line) => String(line).split(String.fromCharCode(10))).map((line) => {
    const visible = terminalText(stripAnsi(line).replace(/\r$/, ''));
    const contentWidth = inner - 2;
    const renderedWidth = Math.min(visible.length, contentWidth);
    const clipped = visible.length > contentWidth ? fit(visible, contentWidth) : visible;
    const style = line.match(/\x1b\[[0-9;]*m/)?.[0] || '';
    return `| ${style}${clipped}${style ? ANSI.reset : ''}${' '.repeat(Math.max(0, contentWidth - renderedWidth))} |`;
  });
  return [
    color(top, tone),
    ...body,
    color(bottom, tone),
  ].join('\n');
}

export function renderTable(columns, rows, width = terminalWidth()) {
  if (!columns.length) return '';
  const safeWidth = Math.max(60, width);

  // Narrow terminals use one readable card per row instead of truncating important columns.
  if (safeWidth < 100 && rows.length > 0) {
    return rows.map((values, rowIndex) => {
      const identifier = values[0] === undefined ? rowIndex + 1 : values[0];
      const details = columns.map((column, index) =>
        `${column.title}: ${values[index] ?? '-'}`,
      );
      return renderPanel(`Registro #${identifier}`, details, safeWidth, 'blue');
    }).join('\n\n');
  }
  const overhead = columns.length * 3 + 1;
  const cellSpace = Math.max(columns.length * 4, safeWidth - overhead);
  const minimumCellWidth = 4;
  const flexibleSpace = cellSpace - columns.length * minimumCellWidth;
  const base = columns.reduce((sum, column) => sum + Math.max(1, column.width), 0);
  const widths = columns.map((column) =>
    minimumCellWidth + Math.floor((Math.max(1, column.width) / base) * flexibleSpace),
  );
  const usedSpace = widths.reduce((sum, value) => sum + value, 0);
  widths[widths.length - 1] += cellSpace - usedSpace;

  const divider = `+${widths.map((value) => '-'.repeat(value + 2)).join('+')}+`;
  const renderRow = (values, header = false) =>
    `| ${values.map((value, index) => {
      const align = columns[index].align || 'left';
      const cell = fit(value, widths[index], align);
      return header ? color(cell, 'bold') : cell;
    }).join(' | ')} |`;

  const result = [
    color(divider, 'gray'),
    renderRow(columns.map((column) => column.title), true),
    color(divider, 'gray'),
  ];
  for (const values of rows) result.push(renderRow(values));
  result.push(color(divider, 'gray'));
  return result.join('\n');
}

export function renderHeader(title, subtitle = '') {
  const width = terminalWidth();
  const lines = [
    color(`FINTERM / ${terminalText(title).toUpperCase()}`, 'bold'),
    subtitle ? color(terminalText(subtitle), 'gray') : '',
    color('='.repeat(Math.min(width, 80)), 'cyan'),
  ].filter(Boolean);
  return lines.join('\n');
}

export function renderDashboard(dashboard, userName = '') {
  const width = terminalWidth();
  const income = Number(dashboard.monthIncome || 0);
  const expense = Number(dashboard.monthExpense || 0);
  const balance = Number(dashboard.totalBalance || 0);
  const ratio = income > 0 ? Math.min(1, expense / income) : expense > 0 ? 1 : 0;
  const barWidth = Math.min(24, Math.max(10, width - 42));
  const filled = Math.round(ratio * barWidth);
  const bar = `[${'#'.repeat(filled)}${'.'.repeat(barWidth - filled)}]`;
  const transactions = dashboard.recentTransactions || [];
  const transactionRows = transactions.slice(0, 8).map((tx) => [
    tx.date,
    tx.type,
    tx.category,
    tx.description,
    formatBRL(tx.amount),
  ]);
  const accountLines = (dashboard.accounts || []).length
    ? dashboard.accounts.map((account) =>
        `#${account.id} ${fit(account.name, Math.min(28, width - 34))} ${fit(account.type, 14)} ${formatBRL(account.balance)}`,
      )
    : ['Nenhuma conta cadastrada.'];

  return [
    renderHeader('Resumo financeiro', userName ? `Bem-vindo, ${userName}` : 'Visao geral da sua vida financeira'),
    renderPanel('Indicadores do mes', [
      `Saldo total      ${color(formatBRL(balance), balance < 0 ? 'red' : 'cyan')}`,
      `Entradas         ${color(`+ ${formatBRL(income)}`, 'green')}`,
      `Saidas           ${color(`- ${formatBRL(expense)}`, 'red')}`,
      `Uso das entradas ${bar} ${(ratio * 100).toFixed(1)}%`,
    ], width),
    renderPanel('Contas', accountLines, width, 'blue'),
    color('Lancamentos recentes', 'bold'),
    renderTable([
      { title: 'Data', width: 12 },
      { title: 'Tipo', width: 10 },
      { title: 'Categoria', width: 16 },
      { title: 'Descricao', width: 30 },
      { title: 'Valor', width: 16, align: 'right' },
    ], transactionRows, width),
  ].join('\n\n');
}

export function renderAccounts(accounts) {
  const rows = (accounts || []).map((account) => [
    account.id,
    account.name,
    account.type,
    formatBRL(account.balance),
  ]);
  return [
    renderHeader('Contas', `${rows.length} conta(s) cadastrada(s)`),
    renderTable([
      { title: 'ID', width: 6 },
      { title: 'Nome', width: 32 },
      { title: 'Tipo', width: 18 },
      { title: 'Saldo', width: 18, align: 'right' },
    ], rows),
  ].join('\n\n');
}

export function renderTransactions(transactions) {
  const list = transactions || [];
  const rows = list.map((tx) => [
    tx.id,
    tx.date,
    tx.type,
    tx.accountName,
    tx.category,
    tx.description,
    formatBRL(tx.amount),
  ]);
  return [
    renderHeader('Lancamentos', `${list.length} registro(s)`),
    renderTable([
      { title: 'ID', width: 5 },
      { title: 'Data', width: 11 },
      { title: 'Tipo', width: 9 },
      { title: 'Conta', width: 16 },
      { title: 'Categoria', width: 15 },
      { title: 'Descricao', width: 28 },
      { title: 'Valor', width: 15, align: 'right' },
    ], rows),
  ].join('\n\n');
}

export function renderBudgets(dashboard) {
  const budgets = dashboard.budgets || [];
  const expenses = new Map((dashboard.expensesByCategory || []).map((item) => [
    item.category.toLowerCase(),
    item.total,
  ]));
  const rows = budgets.map((budget) => {
    const spent = Number(expenses.get(budget.category.toLowerCase()) || 0);
    const pct = budget.limitAmount > 0 ? Math.min(100, (spent / budget.limitAmount) * 100) : 0;
    return [
      budget.id,
      budget.category,
      formatBRL(budget.limitAmount),
      formatBRL(spent),
      `${pct.toFixed(1)}%`,
    ];
  });
  return [
    renderHeader('Orcamentos', `${budgets.length} limite(s) configurado(s)`),
    renderTable([
      { title: 'ID', width: 6 },
      { title: 'Categoria', width: 24 },
      { title: 'Limite', width: 16, align: 'right' },
      { title: 'Gasto', width: 16, align: 'right' },
      { title: 'Uso', width: 10, align: 'right' },
    ], rows),
  ].join('\n\n');
}

export function renderSuccess(message) {
  return color(`[OK] ${terminalText(message)}`, 'green');
}

export function renderError(message) {
  return color(`[ERRO] ${terminalText(message)}`, 'red');
}

export function renderHelp() {
  return [
    renderHeader('Comandos OpenSSL', 'Modo basico/seco: digite comandos de texto nesta conexao TLS.'),
    '',
    'Autenticacao:',
    '  register "Nome completo" <email> <senha>     Criar usuario e entrar',
    '  login <email> <senha>                       Entrar',
    '  logout                                      Encerrar sessao atual',
    '',
    'Consultas:',
    '  dashboard                                   Resumo financeiro',
    '  accounts                                    Listar contas',
    '  transactions [limite]                      Listar lancamentos (1-50)',
    '  budgets                                     Listar orcamentos',
    '',
    'Operacoes:',
    '  account add "Nome da conta" [TIPO] [SALDO]',
    '  account delete <id>',
    '  transaction add <DESPESA|RECEITA> <conta> <categoria> "descricao" <valor> [AAAA-MM-DD]',
    '  transaction delete <id>',
    '  budget set <categoria> <limite>',
    '',
    'Sessao:',
    '  help                                        Mostrar esta ajuda',
    '  quit                                        Fechar conexao',
    '',
    'Conecte usando: openssl s_client -connect HOST:PORT -quiet -crlf',
    'A tela e limpa antes de cada resultado.',
    'A senha e enviada por TLS, mas pode aparecer na tela conforme o eco local do terminal.',
    '',
  ].join('\n');
}
