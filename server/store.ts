import fs from 'node:fs';
import path from 'node:path';
import {
  AccountRecord,
  AccountType,
  BudgetRecord,
  CategorySummary,
  DashboardDto,
  TransactionRecord,
  TransactionType,
  UserRecord,
} from './types.ts';

interface DatabaseState {
  nextUserId: number;
  nextAccountId: number;
  nextTransactionId: number;
  nextBudgetId: number;
  users: UserRecord[];
  accounts: AccountRecord[];
  transactions: TransactionRecord[];
  budgets: BudgetRecord[];
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'finterm.json');

function loadState(): DatabaseState {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseState>;
      return {
        nextUserId: parsed.nextUserId ?? 1,
        nextAccountId: parsed.nextAccountId ?? 1,
        nextTransactionId: parsed.nextTransactionId ?? 1,
        nextBudgetId: parsed.nextBudgetId ?? 1,
        users: parsed.users ?? [],
        accounts: parsed.accounts ?? [],
        transactions: parsed.transactions ?? [],
        budgets: parsed.budgets ?? [],
      };
    }
  } catch {
    // Start fresh if file is missing or unreadable
  }
  return {
    nextUserId: 1,
    nextAccountId: 1,
    nextTransactionId: 1,
    nextBudgetId: 1,
    users: [],
    accounts: [],
    transactions: [],
    budgets: [],
  };
}

const state: DatabaseState = loadState();

function persist(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.warn('Could not persist finterm.json:', err);
  }
}

export const finStore = {
  findUserByEmail(email: string): UserRecord | undefined {
    const normalized = email.trim().toLowerCase();
    return state.users.find((u) => u.email === normalized);
  },

  findUserById(id: number): UserRecord | undefined {
    return state.users.find((u) => u.id === id);
  },

  createUserWithDefaultAccount(
    name: string,
    email: string,
    passwordHash: string,
  ): UserRecord {
    const user: UserRecord = {
      id: state.nextUserId++,
      name: name.trim() || 'Usuário',
      email: email.trim().toLowerCase(),
      passwordHash,
      createdAt: new Date().toISOString(),
    };
    state.users.push(user);

    const defaultAccount: AccountRecord = {
      id: state.nextAccountId++,
      userId: user.id,
      name: 'Carteira Principal',
      type: 'CORRENTE',
      balance: 0,
    };
    state.accounts.push(defaultAccount);
    persist();
    return user;
  },

  getDashboard(userId: number): DashboardDto {
    const accounts = state.accounts
      .filter((a) => a.userId === userId)
      .sort((a, b) => a.id - b.id);
    const transactions = state.transactions
      .filter((t) => t.userId === userId)
      .sort((a, b) => {
        const cmp = b.date.localeCompare(a.date);
        return cmp !== 0 ? cmp : b.id - a.id;
      });
    const budgets = state.budgets.filter((b) => b.userId === userId);

    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const totalBalance = Number(
      accounts.reduce((sum, a) => sum + a.balance, 0).toFixed(2),
    );
    const monthIncome = Number(
      transactions
        .filter((t) => t.date.startsWith(currentMonth) && t.type === 'RECEITA')
        .reduce((sum, t) => sum + t.amount, 0)
        .toFixed(2),
    );
    const monthExpense = Number(
      transactions
        .filter((t) => t.date.startsWith(currentMonth) && t.type === 'DESPESA')
        .reduce((sum, t) => sum + t.amount, 0)
        .toFixed(2),
    );

    const catTotals = new Map<string, number>();
    for (const t of transactions) {
      if (t.date.startsWith(currentMonth) && t.type === 'DESPESA') {
        catTotals.set(t.category, (catTotals.get(t.category) ?? 0) + t.amount);
      }
    }
    const budgetMap = new Map<string, number>(
      budgets.map((b) => [b.category.toLowerCase(), b.limitAmount]),
    );
    const expensesByCategory: CategorySummary[] = Array.from(catTotals.entries())
      .map(([category, total]) => ({
        category,
        total: Number(total.toFixed(2)),
        limit: budgetMap.get(category.toLowerCase()) ?? null,
      }))
      .sort((a, b) => b.total - a.total);

    return {
      totalBalance,
      monthIncome,
      monthExpense,
      accounts: accounts.map(({ id, name, type, balance }) => ({
        id,
        name,
        type,
        balance,
      })),
      expensesByCategory,
      budgets: budgets.map(({ id, category, limitAmount }) => ({
        id,
        category,
        limitAmount,
      })),
      recentTransactions: transactions
        .slice(0, 50)
        .map(({ id, accountId, accountName, type, category, description, amount, date }) => ({
          id,
          accountId,
          accountName,
          type,
          category,
          description,
          amount,
          date,
        })),
    };
  },

  createAccount(
    userId: number,
    name: string,
    type: AccountType,
    initialBalance: number,
  ): Omit<AccountRecord, 'userId'> {
    const account: AccountRecord = {
      id: state.nextAccountId++,
      userId,
      name: name.trim(),
      type,
      balance: Number((Number(initialBalance) || 0).toFixed(2)),
    };
    state.accounts.push(account);
    persist();
    return {
      id: account.id,
      name: account.name,
      type: account.type,
      balance: account.balance,
    };
  },

  deleteAccount(userId: number, accountId: number): boolean {
    const userAccounts = state.accounts.filter((a) => a.userId === userId);
    if (userAccounts.length <= 1) return false;
    const idx = state.accounts.findIndex(
      (a) => a.id === accountId && a.userId === userId,
    );
    if (idx === -1) return false;
    state.accounts.splice(idx, 1);
    state.transactions = state.transactions.filter(
      (t) => !(t.userId === userId && t.accountId === accountId),
    );
    persist();
    return true;
  },

  createTransaction(
    userId: number,
    accountId: number,
    type: TransactionType,
    category: string,
    description: string,
    amount: number,
    date: string,
  ): Omit<TransactionRecord, 'userId'> | null {
    const account = state.accounts.find(
      (a) => a.id === accountId && a.userId === userId,
    );
    if (!account) return null;

    const cleanAmount = Number(Math.abs(amount).toFixed(2));
    account.balance = Number(
      (type === 'RECEITA'
        ? account.balance + cleanAmount
        : account.balance - cleanAmount
      ).toFixed(2),
    );

    const tx: TransactionRecord = {
      id: state.nextTransactionId++,
      userId,
      accountId: account.id,
      accountName: account.name,
      type,
      category: category.trim() || 'Geral',
      description: description.trim() || '-',
      amount: cleanAmount,
      date,
    };
    state.transactions.push(tx);
    persist();
    return {
      id: tx.id,
      accountId: tx.accountId,
      accountName: tx.accountName,
      type: tx.type,
      category: tx.category,
      description: tx.description,
      amount: tx.amount,
      date: tx.date,
    };
  },

  deleteTransaction(userId: number, txId: number): boolean {
    const idx = state.transactions.findIndex(
      (t) => t.id === txId && t.userId === userId,
    );
    if (idx === -1) return false;
    const tx = state.transactions[idx];
    const account = state.accounts.find(
      (a) => a.id === tx.accountId && a.userId === userId,
    );
    if (account) {
      account.balance = Number(
        (tx.type === 'RECEITA'
          ? account.balance - tx.amount
          : account.balance + tx.amount
        ).toFixed(2),
      );
    }
    state.transactions.splice(idx, 1);
    persist();
    return true;
  },

  upsertBudget(
    userId: number,
    category: string,
    limitAmount: number,
  ): Omit<BudgetRecord, 'userId'> {
    const cleanCat = category.trim();
    const cleanLimit = Number(Math.abs(limitAmount).toFixed(2));
    const existing = state.budgets.find(
      (b) => b.userId === userId && b.category.toLowerCase() === cleanCat.toLowerCase(),
    );
    if (existing) {
      existing.category = cleanCat;
      existing.limitAmount = cleanLimit;
      persist();
      return { id: existing.id, category: existing.category, limitAmount: existing.limitAmount };
    }
    const created: BudgetRecord = {
      id: state.nextBudgetId++,
      userId,
      category: cleanCat,
      limitAmount: cleanLimit,
    };
    state.budgets.push(created);
    persist();
    return { id: created.id, category: created.category, limitAmount: created.limitAmount };
  },
};
