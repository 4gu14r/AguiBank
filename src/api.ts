export type AccountType = 'CORRENTE' | 'POUPANCA' | 'INVESTIMENTO' | 'CARTEIRA';
export type TransactionType = 'RECEITA' | 'DESPESA';

export interface AuthSession {
  token: string;
  name: string;
  email: string;
}

export interface AccountDto {
  id: number;
  name: string;
  type: AccountType;
  balance: number;
}

export interface TransactionDto {
  id: number;
  accountId: number;
  accountName: string;
  type: TransactionType;
  category: string;
  description: string;
  amount: number;
  date: string;
}

export interface BudgetDto {
  id: number;
  category: string;
  limitAmount: number;
}

export interface CategorySummary {
  category: string;
  total: number;
  limit: number | null;
}

export interface DashboardDto {
  totalBalance: number;
  monthIncome: number;
  monthExpense: number;
  accounts: AccountDto[];
  expensesByCategory: CategorySummary[];
  budgets: BudgetDto[];
  recentTransactions: TransactionDto[];
}

export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(value) ? value : 0);
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : `Erro HTTP ${res.status}`,
    );
  }
  return data as T;
}

export const finApi = {
  register(name: string, email: string, password: string): Promise<AuthSession> {
    return request<AuthSession>('/api/v1/auth/register', {
      method: 'POST',
      body: { name, email, password },
    });
  },

  login(email: string, password: string): Promise<AuthSession> {
    return request<AuthSession>('/api/v1/auth/login', {
      method: 'POST',
      body: { email, password },
    });
  },

  dashboard(token: string): Promise<DashboardDto> {
    return request<DashboardDto>('/api/v1/dashboard', { token });
  },

  createAccount(
    token: string,
    payload: { name: string; type: AccountType; initialBalance: number },
  ): Promise<AccountDto> {
    return request<AccountDto>('/api/v1/accounts', {
      method: 'POST',
      token,
      body: payload,
    });
  },

  deleteAccount(token: string, id: number): Promise<void> {
    return request<void>(`/api/v1/accounts/${id}`, {
      method: 'DELETE',
      token,
    });
  },

  createTransaction(
    token: string,
    payload: {
      accountId: number;
      type: TransactionType;
      category: string;
      description: string;
      amount: number;
      date: string;
    },
  ): Promise<TransactionDto> {
    return request<TransactionDto>('/api/v1/transactions', {
      method: 'POST',
      token,
      body: payload,
    });
  },

  deleteTransaction(token: string, id: number): Promise<void> {
    return request<void>(`/api/v1/transactions/${id}`, {
      method: 'DELETE',
      token,
    });
  },

  upsertBudget(
    token: string,
    payload: { category: string; limitAmount: number },
  ): Promise<BudgetDto> {
    return request<BudgetDto>('/api/v1/budgets', {
      method: 'POST',
      token,
      body: payload,
    });
  },
};
