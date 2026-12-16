export type AccountType = 'CORRENTE' | 'POUPANCA' | 'INVESTIMENTO' | 'CARTEIRA';
export type TransactionType = 'RECEITA' | 'DESPESA';

export interface UserRecord {
  id: number;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

export interface AccountRecord {
  id: number;
  userId: number;
  name: string;
  type: AccountType;
  balance: number;
}

export interface TransactionRecord {
  id: number;
  userId: number;
  accountId: number;
  accountName: string;
  type: TransactionType;
  category: string;
  description: string;
  amount: number;
  date: string;
}

export interface BudgetRecord {
  id: number;
  userId: number;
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
  accounts: Omit<AccountRecord, 'userId'>[];
  expensesByCategory: CategorySummary[];
  budgets: Omit<BudgetRecord, 'userId'>[];
  recentTransactions: Omit<TransactionRecord, 'userId'>[];
}
