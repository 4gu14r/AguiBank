import type { TLSSocket } from 'node:tls';

interface SimpleRequest {
  id: number;
  method: string;
  route: string;
  body?: unknown;
  token?: string;
}

interface SimpleResponse {
  id: number;
  status: number;
  body: unknown;
}

const MAX_FRAME_BYTES = 64 * 1024;

function routeAllowed(method: string, route: string): boolean {
  if (method === 'POST' && /^\/api\/v1\/auth\/(login|register)$/.test(route)) return true;
  if (method === 'GET' && route === '/api/v1/dashboard') return true;
  if (method === 'POST' && route === '/api/v1/accounts') return true;
  if (method === 'DELETE' && /^\/api\/v1\/accounts\/\d+$/.test(route)) return true;
  if (method === 'POST' && route === '/api/v1/transactions') return true;
  if (method === 'DELETE' && /^\/api\/v1\/transactions\/\d+$/.test(route)) return true;
  if (method === 'POST' && route === '/api/v1/budgets') return true;
  return false;
}

export function attachSimpleProtocol(socket: TLSSocket, apiBaseUrl: string): void {
  let inputBuffer = '';
  let requestQueue = Promise.resolve();

  const send = (response: SimpleResponse) => {
    if (!socket.destroyed) socket.write(`${JSON.stringify(response)}\n`);
  };

  const handleLine = async (line: string): Promise<void> => {
    let request: SimpleRequest;
    try {
      request = JSON.parse(line) as SimpleRequest;
    } catch {
      send({ id: 0, status: 400, body: { error: 'Invalid JSON request.' } });
      return;
    }

    if (
      !Number.isSafeInteger(request.id) ||
      typeof request.method !== 'string' ||
      typeof request.route !== 'string' ||
      !routeAllowed(request.method, request.route)
    ) {
      send({
        id: Number.isSafeInteger(request.id) ? request.id : 0,
        status: 400,
        body: { error: 'Unsupported FinTerm command.' },
      });
      return;
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (request.token) headers.Authorization = `Bearer ${request.token}`;
    if (request.body !== undefined) headers['Content-Type'] = 'application/json';

    try {
      const response = await fetch(new URL(request.route, apiBaseUrl), {
        method: request.method,
        headers,
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
      });
      const body = response.status === 204
        ? null
        : await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
      send({ id: request.id, status: response.status, body });
    } catch {
      send({
        id: request.id,
        status: 503,
        body: { error: 'The FinTerm API is temporarily unavailable.' },
      });
    }
  };

  socket.on('data', (chunk) => {
    inputBuffer += chunk.toString('utf8');
    if (Buffer.byteLength(inputBuffer, 'utf8') > MAX_FRAME_BYTES) {
      socket.end(JSON.stringify({ id: 0, status: 413, body: { error: 'Request too large.' } }) + '\n');
      return;
    }

    let newline = inputBuffer.indexOf('\n');
    while (newline >= 0) {
      const line = inputBuffer.slice(0, newline).trim();
      inputBuffer = inputBuffer.slice(newline + 1);
      newline = inputBuffer.indexOf('\n');
      if (!line) continue;

      requestQueue = requestQueue.then(() => handleLine(line)).catch(() => {
        send({ id: 0, status: 500, body: { error: 'Unable to process request.' } });
      });
    }
  });
}
