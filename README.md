<div align="center">

# AguiBank · FinTerm

### Seu controle financeiro. Direto no terminal.

Uma aplicação de finanças pessoais com duas formas de uso: comandos de texto pelo OpenSSL ou uma interface interativa de tela cheia (TUI), executada localmente no computador do usuário.

</div>

---

## ✨ O que é o FinTerm?

O **FinTerm** é a experiência de terminal do AguiBank. Ele ajuda você a registrar e acompanhar sua vida financeira sem depender de uma interface pesada ou de um navegador.

Com ele, você pode consultar o saldo total e o resumo do mês, organizar contas e carteiras, registrar receitas e despesas, acompanhar lançamentos e definir limites de gastos por categoria.

> **Importante:** o FinTerm é um organizador financeiro. Ele não é um banco, não movimenta dinheiro em instituições financeiras e não importa automaticamente transações bancárias. Os dados são informados e mantidos no próprio sistema.

## 🖥️ Duas maneiras de usar

| Modo | Como funciona | Ideal para |
|---|---|---|
| **Básico / OpenSSL** | Conecte com o OpenSSL e digite comandos de texto. | Acesso rápido, terminais simples e automações. |
| **Interativo / TUI** | Uma interface de tela cheia com painéis, formulários, atalhos e atualização de dados. | Uso diário e navegação visual pelo terminal. |

Os dois modos usam o mesmo servidor, a mesma autenticação e os mesmos dados. A interface interativa no Windows usa apenas um pequeno arquivo cliente: **não é necessário clonar o projeto nem instalar as dependências do repositório no computador do usuário.** O cliente pode ser iniciado pelo PowerShell ou pelo CMD em um terminal com suporte a ANSI/VT. A TUI atualiza somente as linhas alteradas para reduzir o tráfego em conexões remotas.

## 🚀 Quero usar o FinTerm

Comece pelo guia feito para quem quer apenas acessar e utilizar o sistema:

**[Abrir o Guia do Usuário](docs/user-guide.md)**

Ele mostra como conectar pelo PowerShell, abrir a TUI, usar o OpenSSL, cadastrar sua conta e navegar pelos recursos.

## 🧑‍💻 Quero executar ou desenvolver o projeto

O guia técnico explica a arquitetura, os requisitos, a inicialização local, os testes, as configurações e os cuidados de implantação:

**[Abrir o Guia de Desenvolvimento](docs/development.md)**

Para entender portas, TLS e o encaminhamento TCP pelo Portwarp, consulte também:

**[Acesso remoto e configuração TLS](docs/terminal-access.md)**

## 🧭 Como a conexão funciona

~~~text
┌──────────────────────────────┐
│ Seu computador               │
│ PowerShell / Windows         │
│ Node.js + cliente TUI        │
│ OpenSSL s_client             │
└─────────────┬────────────────┘
              │ TLS / Internet
              ▼
┌──────────────────────────────┐
│ Portwarp                     │
│ Porta pública → TCP 8443     │
└─────────────┬────────────────┘
              │
              ▼
┌──────────────────────────────┐
│ Servidor remoto              │
│ Gateway TLS :8443            │
│ API interna 127.0.0.1:3000   │
│ Dados locais em data/        │
└──────────────────────────────┘
~~~

O computador do usuário desenha a TUI e processa cada tecla localmente. O gateway TLS recebe chamadas RPC limitadas à API interna; o servidor autentica, executa as operações e mantém os dados. O modo OpenSSL continua recebendo comandos de texto diretamente.

## 🧰 Tecnologias

- **Node.js 24.12+** — execução do servidor e dos clientes.
- **TypeScript / JavaScript** — lógica da aplicação e do terminal.
- **Express** — API interna.
- **TLS / OpenSSL** — conexão remota criptografada.
- **Python 3.9+** — ponte PTY mantida para compatibilidade com clientes interativos antigos.
- **JSON local** — persistência atual dos dados.

## 🔐 Segurança em primeiro lugar

O projeto gera um certificado TLS autoassinado para desenvolvimento. Ele serve para testar a conexão criptografada, mas não comprova a identidade do servidor. Por isso, o cliente TUI usa **--insecure** apenas nos exemplos de desenvolvimento.

**Antes de expor o serviço para uso real**, configure um certificado confiável para o hostname público e remova **--insecure** dos clientes. Consulte os guias técnicos para os demais cuidados de implantação.

Os registros financeiros ficam atualmente em **data/finterm.json** e não são criptografados em repouso pela aplicação. Proteja o diretório de dados, o segredo JWT e as cópias de segurança. Nunca publique esses arquivos.

---

<div align="center">

**Feito para deixar o controle financeiro mais simples — uma linha de comando por vez.**

</div>
