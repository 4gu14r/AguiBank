import type { DashboardDto } from '../server/types.ts';

export function formatBRL(value: number): string;
export function renderAccounts(accounts: DashboardDto['accounts']): string;
export function renderBudgets(dashboard: DashboardDto): string;
export function renderDashboard(dashboard: DashboardDto, userName?: string): string;
export function renderError(message: string): string;
export function renderHelp(): string;
export function renderSuccess(message: string): string;
export function renderTransactions(transactions: DashboardDto['recentTransactions']): string;
