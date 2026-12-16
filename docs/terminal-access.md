# FinTerm terminal modes

FinTerm exposes one TLS endpoint with two client experiences. Both modes use the
same authentication API and financial data store.

- **Interactive mode** is the default. It opens the full-screen terminal UI
  inside an isolated pseudo-terminal.
- **Simple mode** runs a direct command and prints a formatted report or
  operation result. It does not start the TUI or put the local terminal into raw
  input mode.

## Server requirements

- Node.js 24.12 or newer and npm.
- OpenSSL, used to generate the development TLS certificate.
- Python 3.9 or newer, used to allocate and resize each interactive PTY.
- A TCP tunnel or host forwarding the public TCP port to local port 8443.

On Alpine Linux:

```sh
sudo apk add --no-cache nodejs npm openssl python3
```

On Debian or Ubuntu:

```sh
sudo apt-get update
sudo apt-get install -y nodejs npm openssl python3
```

## Start the server

From the repository root:

```sh
npm install
npm run tls:generate
npm run dev
```

The service starts:

- Internal JSON API on `127.0.0.1:3000` (not publicly exposed).
- TLS command gateway on `0.0.0.0:8443`.

Configure the TCP tunnel to forward its public port to local port 8443. Do not
expose API port 3000 directly to the internet.

## Interactive mode

From Windows PowerShell, Windows Terminal, WSL, or another interactive terminal:

```powershell
node cli/connect.mjs HOST PUBLIC_PORT --insecure
```

Omit `--insecure` when the server uses a trusted certificate. The development
certificate is self-signed, so `--insecure` is only for local testing.

The interactive client forwards raw keyboard input, answers terminal-size
queries, and sends resize events immediately. It restores the local terminal
when the session closes.

### Interactive keyboard shortcuts

| Key | Action |
|---|---|
| Tab / Shift+Tab | Move between form fields |
| Enter | Move to the next field; submit from the final field |
| F1 | Financial overview |
| F2 | Transactions |
| F3 | New transaction |
| F4 | Accounts |
| F5 | Refresh data |
| F6 | Toggle income / expense on the transaction form |
| F7 | Budgets |
| F8 | Toggle between account list and account form |
| Delete | Delete the selected transaction or account |
| F9 | Log out locally |
| Esc | Close the terminal session |
| Ctrl+C | Close the terminal session |

In the Accounts tab, press F8 to focus the account list, use Up/Down to select
an account, and press Delete to remove it. Press F8 again or Enter to return to
the account form. The server prevents deleting the last remaining account.

## Simple command mode

Simple mode is a command-oriented client that returns formatted, colorized
panels and tables. It uses the same TLS host and public port:

```powershell
node cli/connect.mjs HOST PUBLIC_PORT --insecure --simple dashboard
```

Available commands:

```text
--simple help
--simple login EMAIL
--simple register "Full Name" EMAIL
--simple logout
--simple dashboard
--simple accounts
--simple transactions [LIMIT]
--simple budgets
--simple account add "Account Name" [TYPE] [INITIAL_BALANCE]
--simple account delete ID
--simple transaction add TYPE ACCOUNT_ID CATEGORY "DESCRIPTION" AMOUNT [YYYY-MM-DD]
--simple transaction delete ID
--simple budget set CATEGORY LIMIT
```

The password is requested without echoing it to the terminal. After login or
registration, the client stores the session token in the local user profile with
restricted file permissions on POSIX systems. The simple client can then run
reports without repeatedly asking for credentials. Use `logout` to remove that
local token.

Reports are rendered with ASCII borders and responsive column widths so they
remain readable in PowerShell, Windows Terminal, WSL, and common Unix shells.
User-provided text is transliterated only for display; server-side data is not
changed.

## OpenSSL diagnostic only

`openssl s_client` can verify that the public TLS endpoint accepts a
connection, but it is not the recommended interactive client. It does not
provide the local raw-key handling and terminal-size management that the
FinTerm client provides.

For a TLS connectivity check only:

```sh
openssl s_client -connect HOST:PUBLIC_PORT -servername localhost -quiet
```

## Session and safety limits

Each interactive TLS connection receives an isolated pseudo-terminal and a
temporary home directory. Tokens stored inside that temporary directory are
removed when the connection closes. Simple mode stores its session token on the
client machine instead.

The gateway defaults to 10 concurrent connections, 20 new connections per IP
per 10 minutes, and a 30-minute idle timeout. These limits can be changed with
the variables in `.env.example`.

The current JSON data store is a local file under `data/`. Keep that directory
on persistent storage for a long-running deployment and back it up regularly.
