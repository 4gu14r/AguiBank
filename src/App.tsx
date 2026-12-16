import { useCallback, useEffect, useState } from 'react';
import { AuthSession, DashboardDto, finApi } from './api';
import { ShellView } from './ShellView';
import { TuiView } from './TuiView';

const SESSION_KEY = 'finterm_session';

function readStoredSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    return parsed?.token ? parsed : null;
  } catch {
    return null;
  }
}

export function App() {
  const [mode, setMode] = useState<'tui' | 'shell'>('tui');
  const [session, setSession] = useState<AuthSession | null>(() => readStoredSession());
  const [dashboard, setDashboard] = useState<DashboardDto | null>(null);
  const [statusMsg, setStatusMsg] = useState('Conectado via HTTPS · [F10] para Shell ou comandos locais');

  const handleSessionChange = useCallback((next: AuthSession | null) => {
    setSession(next);
    if (next) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    } else {
      localStorage.removeItem(SESSION_KEY);
      setDashboard(null);
      setStatusMsg('Sessão encerrada.');
    }
  }, []);

  const refreshDashboard = useCallback(async () => {
    if (!session) return;
    try {
      const data = await finApi.dashboard(session.token);
      setDashboard(data);
      setStatusMsg(`Atualizado às ${new Date().toLocaleTimeString('pt-BR')}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao sincronizar';
      setStatusMsg(`Erro: ${msg}`);
      if (msg.includes('401') || msg.includes('expirada') || msg.includes('inválido')) {
        handleSessionChange(null);
      }
    }
  }, [session, handleSessionChange]);

  useEffect(() => {
    if (session) {
      void refreshDashboard();
    }
  }, [session, refreshDashboard]);

  if (mode === 'shell') {
    return (
      <ShellView
        session={session}
        onSessionChange={handleSessionChange}
        onRefresh={refreshDashboard}
        onSwitchToTui={() => setMode('tui')}
      />
    );
  }

  return (
    <TuiView
      session={session}
      dashboard={dashboard}
      statusMsg={statusMsg}
      onSessionChange={handleSessionChange}
      onRefresh={refreshDashboard}
      onStatus={setStatusMsg}
      onSwitchToShell={() => setMode('shell')}
    />
  );
}

export default App;
