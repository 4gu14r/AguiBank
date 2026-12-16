import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import express, { NextFunction, Request, Response } from 'express';
import { signToken, verifyToken } from './server/jwt.ts';
import { finStore } from './server/store.ts';
import { AccountType, TransactionType } from './server/types.ts';

interface AuthRequest extends Request {
  userId?: number;
}

const VALID_ACCOUNT_TYPES: AccountType[] = [
  'CORRENTE',
  'POUPANCA',
  'INVESTIMENTO',
  'CARTEIRA',
];

function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token ausente ou inválido' });
    return;
  }
  const payload = verifyToken(header.slice(7).trim());
  if (!payload) {
    res.status(401).json({ error: 'Sessão expirada ou inválida' });
    return;
  }
  const uid = Number(payload.sub);
  if (!Number.isFinite(uid) || !finStore.findUserById(uid)) {
    res.status(401).json({ error: 'Usuário não encontrado' });
    return;
  }
  req.userId = uid;
  next();
}

function resolveOrigin(req: Request): string {
  const proto =
    (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() ||
    req.protocol ||
    'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.set('trust proxy', 1);
  app.use(express.json());

  // --- Auth API ---
  app.post('/api/v1/auth/register', async (req: Request, res: Response) => {
    const { name = '', email = '', password = '' } = req.body as Record<string, string>;
    const cleanEmail = String(email).trim().toLowerCase();
    const cleanPassword = String(password);
    const cleanName = String(name).trim() || 'Usuário';

    if (!cleanEmail || !cleanEmail.includes('@') || cleanPassword.length < 4) {
      res.status(400).json({ error: 'Informe um e-mail válido e senha com ao menos 4 caracteres.' });
      return;
    }
    if (finStore.findUserByEmail(cleanEmail)) {
      res.status(409).json({ error: 'E-mail já cadastrado' });
      return;
    }

    const hash = await bcrypt.hash(cleanPassword, 10);
    const user = finStore.createUserWithDefaultAccount(cleanName, cleanEmail, hash);
    const token = signToken(user.id, user.email);
    res.status(201).json({ token, name: user.name, email: user.email });
  });

  app.post('/api/v1/auth/login', async (req: Request, res: Response) => {
    const { email = '', password = '' } = req.body as Record<string, string>;
    const user = finStore.findUserByEmail(String(email));
    if (!user) {
      res.status(401).json({ error: 'Credenciais inválidas' });
      return;
    }
    const valid = await bcrypt.compare(String(password), user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Credenciais inválidas' });
      return;
    }
    const token = signToken(user.id, user.email);
    res.json({ token, name: user.name, email: user.email });
  });

  // --- Finance API ---
  app.get('/api/v1/dashboard', requireAuth, (req: AuthRequest, res: Response) => {
    res.json(finStore.getDashboard(req.userId!));
  });

  app.post('/api/v1/accounts', requireAuth, (req: AuthRequest, res: Response) => {
    const { name = '', type = 'CORRENTE', initialBalance = 0 } = req.body as {
      name?: string;
      type?: string;
      initialBalance?: number;
    };
    const cleanName = String(name).trim();
    if (!cleanName) {
      res.status(400).json({ error: 'Nome da conta é obrigatório.' });
      return;
    }
    const upperType = String(type).toUpperCase() as AccountType;
    const safeType: AccountType = VALID_ACCOUNT_TYPES.includes(upperType)
      ? upperType
      : 'CORRENTE';
    const created = finStore.createAccount(req.userId!, cleanName, safeType, Number(initialBalance) || 0);
    res.status(201).json(created);
  });

  app.delete('/api/v1/accounts/:id', requireAuth, (req: AuthRequest, res: Response) => {
    const accountId = Number(req.params.id);
    if (!finStore.deleteAccount(req.userId!, accountId)) {
      res.status(400).json({ error: 'Não foi possível excluir a conta (mantenha ao menos 1 conta).' });
      return;
    }
    res.status(204).end();
  });

  app.post('/api/v1/transactions', requireAuth, (req: AuthRequest, res: Response) => {
    const {
      accountId,
      type = 'DESPESA',
      category = 'Geral',
      description = '-',
      amount,
      date,
    } = req.body as {
      accountId?: number;
      type?: string;
      category?: string;
      description?: string;
      amount?: number;
      date?: string;
    };

    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      res.status(400).json({ error: 'Valor deve ser maior que zero.' });
      return;
    }

    const txType: TransactionType =
      String(type).toUpperCase() === 'RECEITA' ? 'RECEITA' : 'DESPESA';
    const txDate =
      typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? date
        : new Date().toISOString().slice(0, 10);

    const created = finStore.createTransaction(
      req.userId!,
      Number(accountId),
      txType,
      String(category),
      String(description),
      parsedAmount,
      txDate,
    );

    if (!created) {
      res.status(404).json({ error: 'Conta não encontrada.' });
      return;
    }
    res.status(201).json(created);
  });

  app.delete('/api/v1/transactions/:id', requireAuth, (req: AuthRequest, res: Response) => {
    const txId = Number(req.params.id);
    if (!finStore.deleteTransaction(req.userId!, txId)) {
      res.status(404).json({ error: 'Lançamento não encontrado.' });
      return;
    }
    res.status(204).end();
  });

  app.post('/api/v1/budgets', requireAuth, (req: AuthRequest, res: Response) => {
    const { category = '', limitAmount } = req.body as {
      category?: string;
      limitAmount?: number;
    };
    const parsedLimit = Number(limitAmount);
    if (!String(category).trim() || !Number.isFinite(parsedLimit) || parsedLimit <= 0) {
      res.status(400).json({ error: 'Categoria e teto mensal (> 0) são obrigatórios.' });
      return;
    }
    const budget = finStore.upsertBudget(req.userId!, String(category), parsedLimit);
    res.status(201).json(budget);
  });

  app.get('/api/v1/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'FinTerm' });
  });

  // --- Standalone Multi-OS CLI Client Distribution ---
  app.get('/finterm.mjs', (req: Request, res: Response) => {
    const cliPath = path.join(process.cwd(), 'cli', 'finterm.mjs');
    if (!fs.existsSync(cliPath)) {
      res.status(404).type('text/plain').send('CLI script not found');
      return;
    }
    const origin = resolveOrigin(req);
    const content = fs
      .readFileSync(cliPath, 'utf8')
      .replace('__DEFAULT_SERVER_URL__', origin);
    res.type('text/javascript; charset=utf-8').send(content);
  });

  app.get('/install.sh', (req: Request, res: Response) => {
    const origin = resolveOrigin(req);
    res.type('text/plain; charset=utf-8').send(
`#!/usr/bin/env bash
set -euo pipefail
curl -fsSL "${origin}/finterm.mjs" -o finterm.mjs
chmod +x finterm.mjs
FINTERM_URL="${origin}" node finterm.mjs "$@"
`,
    );
  });

  app.get('/install.ps1', (req: Request, res: Response) => {
    const origin = resolveOrigin(req);
    res.type('text/plain; charset=utf-8').send(
`$ErrorActionPreference = "Stop"
Invoke-WebRequest -Uri "${origin}/finterm.mjs" -OutFile "finterm.mjs"
$env:FINTERM_URL = "${origin}"
node .\\finterm.mjs @args
`,
    );
  });

  // --- Vite Dev Middleware or Production Static Files ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FinTerm server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
