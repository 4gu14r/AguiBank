# FinTerm remote terminal access

FinTerm's public entry point is a raw TLS terminal. The Express API stays bound to
127.0.0.1 and is used internally by the TUI; the terminal gateway listens on TCP
port 8443 by default. The browser UI is not mounted when the default terminal
server is started.

## Requirements

- Node.js 24.12 or newer and npm.
- OpenSSL, used to generate a local development certificate.
- util-linux `script`, used to allocate a pseudo-terminal for every client.
- A TCP tunnel or hosting provider that forwards the public TCP port to
  127.0.0.1:8443.

On Alpine Linux:

```sh
sudo apk add --no-cache nodejs npm openssl util-linux
```

On Debian or Ubuntu:

```sh
sudo apt-get update
sudo apt-get install -y nodejs npm openssl util-linux
```

## Start the terminal service

From the repository root:

```sh
npm install
npm run tls:generate
npm run dev
```

The service starts two listeners:

- Internal JSON API: `127.0.0.1:3000` (not exposed publicly).
- Public TLS terminal: `0.0.0.0:8443`.

Configure the TCP tunnel to forward to local port 8443. Do not expose API port
3000 to the internet.

## Connect from a client terminal

```sh
openssl s_client -connect HOST:PUBLIC_PORT -servername localhost -quiet
```

For the development certificate, OpenSSL reports a self-signed certificate
verification warning. This is expected during local testing. Do not use the
development certificate for a production service; install a publicly trusted
certificate and configure `TLS_CERT_PATH` and `TLS_KEY_PATH`.

On connection, FinTerm enters its full-screen alternate terminal buffer and
clears/redraws the screen as the TUI changes. The first screen is the Login /
Register / Exit menu. The TUI itself handles authentication and financial
operations through the same API and data store as the project.

## Session isolation and limits

Each incoming TLS connection receives a separate pseudo-terminal and temporary
home directory. Its local CLI session token is removed when the connection
closes, so clients do not share a saved authentication token. User accounts,
accounts, transactions and budgets remain in the server-side data store.

Defaults limit the service to 10 concurrent terminal sessions and 20 new
connections per IP per 10 minutes. Idle sessions close after 30 minutes. These
limits can be adjusted through the environment variables in `.env.example`.

The current JSON data store is a local file under `data/`. Keep that directory
on persistent storage for a long-running deployment and back it up regularly.
