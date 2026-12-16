import type { TLSSocket } from 'node:tls';

const MAX_FRAME_BYTES = 32 * 1024;
const MAX_IN_FLIGHT_REQUESTS = 32;
const ALLOWED_METHODS = new Set(['GET', 'POST', 'DELETE']);

type RpcRequest = {
  id?: string | number;
  method?: string;
  route?: string;
  token?: string;
  body?: unknown;
};

function isValidId(value: unknown): value is string | number {
  return (
    (typeof value === 'string' && value.length > 0 && value.length <= 128) ||
    (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
  );
}

export function attachRpcGateway(socket: TLSSocket, apiBaseUrl: string): void {
  let inputBuffer = '';
  let inFlight = 0;

  const send = (message: Record<string, unknown>): void => {
    if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
  };

  const respondError = (id: string | number | null, status: number, message: string): void => {
    send({ id, status, data: { error: message } });
  };

  const execute = async (request: RpcRequest): Promise<void> => {
    const id = isValidId(request.id) ? request.id : null;
    if (id === null) {
      respondError(null, 400, 'Invalid RPC request identifier.');
      return;
    }

    const method = String(request.method || 'GET').toUpperCase();
    if (!ALLOWED_METHODS.has(method)) {
      respondError(id, 405, 'Method not allowed.');
      return;
    }

    if (typeof request.route !== 'string' || request.route.length > 2048) {
      respondError(id, 400, 'Invalid API route.');
      return;
    }

    let target: URL;
    try {
      target = new URL(request.route, apiBaseUrl);
    } catch {
      respondError(id, 400, 'Invalid API route.');
      return;
    }

    const apiOrigin = new URL(apiBaseUrl).origin;
    if (target.origin !== apiOrigin || !target.pathname.startsWith('/api/v1/')) {
      respondError(id, 403, 'Route is not available through the terminal gateway.');
      return;
    }

    if (request.token !== undefined && typeof request.token !== 'string') {
      respondError(id, 400, 'Invalid authentication token.');
      return;
    }

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (request.token) headers.Authorization = `Bearer ${request.token}`;
    if (request.body !== undefined) headers['Content-Type'] = 'application/json';

    try {
      const response = await fetch(target, {
        method,
        headers,
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
      });
      const data = response.status === 204
        ? null
        : await response.json().catch(() => ({}));
      send({
        id,
        status: response.status,
        data,
      });
    } catch {
      respondError(id, 502, 'Unable to reach the internal FinTerm API.');
    }
  };

  socket.on('data', (chunk) => {
    inputBuffer += chunk.toString('utf8');
    if (Buffer.byteLength(inputBuffer, 'utf8') > MAX_FRAME_BYTES) {
      respondError(null, 413, 'RPC frame too large.');
      socket.destroy();
      return;
    }

    let newline = inputBuffer.indexOf('\n');
    while (newline >= 0) {
      const line = inputBuffer.slice(0, newline).replace(/\r$/, '');
      inputBuffer = inputBuffer.slice(newline + 1);
      newline = inputBuffer.indexOf('\n');
      if (!line) continue;

      if (Buffer.byteLength(line, 'utf8') > MAX_FRAME_BYTES) {
        respondError(null, 413, 'RPC frame too large.');
        socket.destroy();
        return;
      }

      let request: RpcRequest;
      try {
        request = JSON.parse(line) as RpcRequest;
      } catch {
        respondError(null, 400, 'Malformed RPC request.');
        continue;
      }

      if (inFlight >= MAX_IN_FLIGHT_REQUESTS) {
        respondError(isValidId(request.id) ? request.id : null, 429, 'Too many concurrent requests.');
        continue;
      }

      inFlight += 1;
      void execute(request).finally(() => {
        inFlight -= 1;
      });
    }
  });
}
