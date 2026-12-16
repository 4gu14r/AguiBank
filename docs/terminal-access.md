# FinTerm terminal modes

FinTerm exposes one TLS endpoint with two deliberately separate experiences.
Both modes use the same authentication API and financial data store.

- **Basic / dry mode:** connect with the OpenSSL `s_client` program, type a
  command, and receive a clean text report. No Node client, TUI, JSON handshake,
  or private preface is required.
- **Interactive mode:** connect with the FinTerm terminal client to open the
  full-screen TUI with live resizing and keyboard shortcuts.

## Server requirements

- Node.js 24.12 or newer and npm.
- OpenSSL, used to generate the development TLS certificate and to connect in
  basic mode.
- Python 3.9 or newer, used for the interactive pseudo-terminal bridge.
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

The service starts the internal JSON API on `127.0.0.1:3000` and the public TLS
gateway on `0.0.0.0:8443`. Configure the TCP tunnel to forward its public port
to local port 8443. Do not expose API port 3000 directly to the internet.

## Basic / dry mode with OpenSSL

This is the intended command-line mode. Run OpenSSL directly; there is no
FinTerm Node client wrapper:

```sh
openssl s_client -connect HOST:PUBLIC_PORT -servername HOST -quiet -crlf
```

For production, use a trusted TLS certificate. The development certificate is self-signed; OpenSSL's default `s_client` mode does not enforce certificate verification unless verification options are requested.

Once connected, the server displays a `finterm>` prompt. Type `help` to see
the available commands. Each command is one line, and the server prints the
result followed by another prompt.

### Commands

```text
register "Full Name" <email> <password>
login <email> <password>
logout

dashboard
accounts
transactions [limit]
budgets

account add "Account Name" [TYPE] [INITIAL_BALANCE]
account delete <id>

transaction add <DESPESA|RECEITA> <account_id> <category> "description" <amount> [YYYY-MM-DD]
transaction delete <id>

budget set <category> <limit>

help
quit
```

Examples:

```text
login joao@example.com MyPassword123!
dashboard
transactions 10
account add "Conta Corrente" CORRENTE 500
transaction add DESPESA 1 Alimentacao "Mercado da semana" 125.90
budget set Alimentacao 800
quit
```

The password is transported inside the encrypted TLS connection, but a normal
terminal may locally echo what you type. OpenSSL does not disable local input
echo. In WSL or Git Bash, you can suppress it for the session and restore it
automatically when OpenSSL exits:

```sh
saved_stty=$(stty -g)
trap 'stty "$saved_stty"' EXIT INT TERM
stty -echo
openssl s_client -connect HOST:PUBLIC_PORT -servername HOST -quiet -crlf
```

If terminal input echo gets stuck off, run `stty echo`. On PowerShell, local
echo behaviour is controlled by the terminal and is not hidden by
`openssl s_client`.

The login token lives only in memory for the current TLS connection. If you
disconnect, reconnect, and log in again. The server never writes the password
or token to its logs.

## Interactive mode

The interactive experience remains a separate FinTerm client. From PowerShell,
Windows Terminal, WSL, or another interactive terminal:

```powershell
node cli/connect.mjs HOST PUBLIC_PORT --insecure
```

Omit `--insecure` when the server certificate is trusted. The development
certificate is self-signed, so `--insecure` is only for local testing.

The client sends its terminal dimensions immediately after TLS connects. The
gateway uses that response to select the interactive PTY instead of the
OpenSSL text shell.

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
| Esc / Ctrl+C | Close the terminal session |

In the Accounts tab, press F8 to focus the account list, use Up/Down to select
an account, and press Delete to remove it. Press F8 again or Enter to return to
the account form. The server prevents deleting the last remaining account.

## TLS diagnostic

To check the TLS endpoint without entering the FinTerm command shell:

```sh
openssl s_client -connect HOST:PUBLIC_PORT -servername HOST
```

## Session and safety limits

The gateway defaults to 10 concurrent connections, 20 new connections per IP
per 10 minutes, and a 30-minute idle timeout. These limits can be changed with
the variables in `.env.example`.

Each interactive connection gets an isolated pseudo-terminal and temporary
home directory. The OpenSSL shell keeps its authentication token only in
server-side memory for the lifetime of that TLS connection.

The current JSON data store is a local file under `data/`. Keep that directory
on persistent storage for a long-running deployment and back it up regularly.
