# 🧑‍💻 FinTerm — Guia de Desenvolvimento

Este documento é a referência para quem precisa executar, entender, testar, manter ou implantar o FinTerm.

## 1. Visão geral da arquitetura

O FinTerm oferece duas experiências de terminal sobre o mesmo servidor TLS:

1. **Modo básico:** um cliente OpenSSL puro, com comandos de texto linha a linha.
2. **Modo interativo:** a TUI é executada e desenhada no computador do usuário. O cliente envia chamadas RPC por TLS somente quando precisa ler ou alterar dados.

As duas experiências compartilham autenticação, API e armazenamento. O cliente interativo não precisa executar o servidor localmente: pode ser baixado como um único arquivo e conectar-se a um servidor remoto.

~~~text
                 CLIENTES REMOTOS
┌───────────────────────────────────────────────────────────┐
│  CMD / PowerShell / Windows Terminal / Unix                │
│  Node.js + connect.mjs + finterm.mjs + format.mjs           │
│  TUI local: teclado e renderização sem round-trip por tecla │
│            │                                               │
│  OpenSSL s_client                                          │
│  modo texto                                                │
└────────────┬──────────────────────────────────────────────┘
             │ TCP + TLS
             ▼
       Hostname / Porta pública
             │
             ▼
       Túnel TCP (Portwarp)
             │
             ▼
┌───────────────────────────────────────────────────────────┐
│                    SERVIDOR FINTERM                        │
│                                                           │
│  terminal-server.ts                                        │
│  Gateway TLS: 0.0.0.0:8443                                 │
│       │                                                   │
│       ├── OpenSSL → terminal/openssl-shell.ts              │
│       │                                                   │
│       ├── TUI local → terminal/rpc-gateway.ts              │
│       │                 └── API interna 127.0.0.1:3000     │
│       │                                                   │
│       └── Cliente legado → terminal/pty_bridge.py          │
│                                                           │
│  API Express interna: 127.0.0.1:3000                       │
│       ├── autenticação / JWT                               │
│       ├── contas, lançamentos e orçamentos                 │
│       └── server/store.ts → data/finterm.json              │
└───────────────────────────────────────────────────────────┘
~~~

### Como o gateway escolhe o modo?

O cliente TUI atualizado envia o preâmbulo **FINTERM-RPC/1** logo após a conexão TLS. O gateway direciona essa sessão ao módulo **terminal/rpc-gateway.ts**, que encaminha somente rotas permitidas da API interna. O desenho da tela e o tratamento das teclas acontecem localmente.

Clientes interativos antigos que enviam a resposta de tamanho de terminal continuam sendo encaminhados à ponte PTY legada.

O OpenSSL não envia nenhum preâmbulo do FinTerm. Quando nenhum protocolo é reconhecido, o gateway seleciona o shell de texto após uma janela curta de negociação. O modo básico continua usando diretamente o OpenSSL e não exige um handshake privado.

### Compatibilidade de terminais

O cliente interativo local depende de um terminal real (TTY), entrada em modo raw e suporte a sequências ANSI/VT. Isso inclui terminais modernos em Windows, macOS e Linux, como Windows Terminal com CMD ou PowerShell, WSL, GNOME Terminal, Konsole e iTerm2.

Não existe uma TUI de tela cheia que possa garantir o mesmo comportamento em **todo** shell, console legado, saída redirecionada ou painel de terminal de IDE. O shell (CMD, PowerShell, Bash) e o emulador de terminal são camadas diferentes. Quando o ambiente não fornece TTY, entrada raw ou ANSI/VT, o usuário deve usar o modo básico OpenSSL, que é orientado a linhas e mais tolerante.

Os comandos de download e inicialização do cliente Windows são documentados separadamente para PowerShell e CMD em [Guia do Usuário](user-guide.md).


## 2. Requisitos

| Dependência | Versão / finalidade |
|---|---|
| Node.js | **24.12.0 ou superior**. Servidor e cliente interativo. |
| npm | Gerenciamento das dependências do projeto. |
| Python | **3.9 ou superior**. Ponte PTY para compatibilidade com clientes interativos antigos. |
| OpenSSL | Geração do certificado de desenvolvimento e cliente do modo básico. |
| Túnel TCP | Encaminha a porta pública para a porta TLS local 8443. |

O cliente remoto **cli/connect.mjs** não precisa de npm nem das dependências completas do projeto. Ele usa os módulos nativos do Node.js.

## 3. Executar localmente

Clone o repositório e entre na pasta:

~~~bash
git clone https://github.com/4gu14r/AguiBank.git
cd AguiBank
~~~

Instale as dependências:

~~~bash
npm install
~~~

Gere um certificado TLS de desenvolvimento:

~~~bash
npm run tls:generate
~~~

Inicie o servidor:

~~~bash
npm run dev
~~~

Na inicialização, o serviço sobe a API interna e o gateway TLS. A saída esperada inclui mensagens semelhantes a:

~~~text
FinTerm API listening on http://127.0.0.1:3000 (loopback only)
FinTerm terminal gateway listening on 0.0.0.0:8443
FinTerm API available internally at http://127.0.0.1:3000
~~~

Mantenha o processo ativo enquanto os clientes estiverem conectados.

### Teste local básico

Em outro terminal na mesma máquina:

~~~bash
openssl s_client -connect 127.0.0.1:8443 -servername localhost -quiet -crlf
~~~

Quando aparecer **finterm>**, execute **help**.

### Teste interativo local

Em outro terminal:

~~~bash
node cli/connect.mjs localhost 8443 --insecure
~~~

A opção é necessária para aceitar o certificado autoassinado gerado pelo script de desenvolvimento.

## 4. Portas e exposição de rede

| Serviço | Endereço padrão | Exposição |
|---|---|---|
| API Express | **127.0.0.1:3000** | Somente loopback; não publicar na internet. |
| Gateway TLS | **0.0.0.0:8443** | Ponto de entrada dos clientes remotos. |

Configure o túnel TCP para encaminhar:

~~~text
PORTA PÚBLICA → PORTA LOCAL 8443
~~~

**Não encaminhe a porta 3000 para a internet.** Os clientes devem acessar apenas o gateway TLS.

### Portwarp no Codespaces

Com o servidor ativo em um terminal, abra outro terminal no Codespace.

Liste os túneis configurados:

~~~bash
pwrp tunnels
~~~

Inicie o túnel configurado (ajuste o índice se necessário):

~~~bash
pwrp connect 1 --detach
~~~

Confira as sessões:

~~~bash
pwrp ps --once
~~~

Faça o diagnóstico do agente:

~~~bash
pwrp doctor
~~~

Um túnel listado como **enabled** e **idle** está configurado, mas não possui uma sessão ativa. Para aceitar conexões remotas, o Portwarp precisa estar conectado e encaminhando para a porta 8443.

## 5. Configuração do servidor

O arquivo **.env.example** documenta as variáveis aceitas. O processo lê variáveis do ambiente; configure-as no ambiente de execução ou no mecanismo de configuração do seu deploy.

| Variável | Padrão | Descrição |
|---|---:|---|
| **API_HOST** | 127.0.0.1 | Host da API. O gateway força loopback no modo terminal-only. |
| **API_PORT** | 3000 | Porta da API interna. |
| **TERMINAL_HOST** | 0.0.0.0 | Interface de rede do gateway TLS. |
| **TERMINAL_PORT** | 8443 | Porta TLS de clientes. |
| **PYTHON_EXECUTABLE** | python3 | Executável Python usado pela ponte PTY. |
| **TLS_CERT_PATH** | certs/cert.pem | Caminho do certificado TLS. |
| **TLS_KEY_PATH** | certs/key.pem | Caminho da chave privada TLS. |
| **MAX_TERMINAL_SESSIONS** | 10 | Número máximo de sessões simultâneas. |
| **MAX_CONNECTIONS_PER_IP** | 20 | Novas conexões permitidas por IP na janela. |
| **CONNECTION_RATE_WINDOW_MS** | 600000 | Janela do limite de conexões: 10 minutos. |
| **TERMINAL_IDLE_TIMEOUT_MS** | 1800000 | Encerramento por inatividade: 30 minutos. |
| **JWT_SECRET** | gerado/persistido | Segredo estável para assinatura dos tokens. |

Recomenda-se definir um **JWT_SECRET** estável com pelo menos 32 caracteres em ambientes persistentes. Se omitido, o projeto gera e guarda um segredo em **data/.jwt-secret**.

## 6. Certificados TLS

O script **scripts/generate-dev-cert.sh** cria:

- **certs/key.pem:** chave privada.
- **certs/cert.pem:** certificado autoassinado.
- Identidade de desenvolvimento **CN=localhost**, com SAN **DNS:localhost**.
- Validade de 30 dias.

Esse certificado é apropriado para desenvolvimento local, não para uma publicação com hostname público.

### Produção

Antes de disponibilizar o FinTerm para uso real:

1. Emita ou obtenha um certificado TLS de uma autoridade confiável para o hostname público utilizado pelos clientes.
2. Garanta que o certificado inclua o hostname em **Subject Alternative Name (SAN)**.
3. Configure **TLS_CERT_PATH** e **TLS_KEY_PATH** para apontarem para os arquivos corretos.
4. Proteja a chave privada e limite o acesso ao arquivo.
5. Conecte os clientes sem **--insecure** e exija validação de certificado no OpenSSL.

No cliente TUI, **--insecure** configura **rejectUnauthorized: false**. Use somente para testes com o certificado autoassinado.

No OpenSSL, uma conexão de produção deve validar a cadeia de confiança e o hostname. Exemplo, supondo que o certificado da autoridade certificadora esteja em um arquivo local:

~~~bash
openssl s_client \
  -connect HOST:PUBLIC_PORT \
  -servername HOST \
  -CAfile /path/to/trusted-ca.pem \
  -verify_hostname HOST \
  -verify_return_error \
  -quiet -crlf
~~~

## 7. Persistência e dados

O armazenamento atual é um arquivo JSON local:

~~~text
data/
├── finterm.json
└── .jwt-secret
~~~

O arquivo **data/finterm.json** guarda usuários, hashes de senha, contas, saldos, lançamentos e orçamentos. As senhas são armazenadas como hashes bcrypt; elas não são gravadas em texto puro.

**Atenção:** os demais dados financeiros no JSON não são criptografados em repouso pela aplicação. Proteja o disco, as permissões do diretório e os backups.

Cuidados obrigatórios:

- Mantenha **data/** em armazenamento persistente.
- Faça backup de **data/finterm.json** e **data/.jwt-secret** juntos.
- Restrinja o acesso ao diretório de dados.
- Não versione dados, certificados ou segredos.
- Não publique **certs/key.pem**.
- Não execute múltiplas instâncias compartilhando o arquivo JSON sem uma estratégia explícita de armazenamento e sincronização.

As pastas **data/** e **certs/** são ignoradas pelo Git. Perder o segredo JWT pode invalidar as sessões; perder o arquivo JSON pode significar perder os dados financeiros.

## 8. Estrutura do repositório

~~~text
AguiBank/
├── cli/
│   ├── connect.mjs          # Inicializador do cliente interativo local
│   ├── finterm.mjs          # TUI local, RPC TLS e comandos CLI
│   ├── format.mjs           # Painéis, tabelas e relatórios
│   └── format.d.mts         # Tipos para o módulo de formatação
├── docs/
│   ├── user-guide.md        # Manual para usuários
│   ├── terminal-access.md   # Rede, túnel e TLS
│   └── development.md       # Este documento
├── scripts/
│   └── generate-dev-cert.sh # Certificado local autoassinado
├── server/
│   ├── jwt.ts               # Assinatura e validação de JWT
│   ├── store.ts             # Persistência JSON
│   └── types.ts             # Tipos compartilhados
├── terminal/
│   ├── openssl-shell.ts     # Comandos do modo básico
│   ├── policy.ts            # Limites de conexão
│   └── pty_bridge.py        # Ponte PTY para a TUI
├── server.ts                # API Express
├── terminal-server.ts       # Gateway TLS e inicialização
└── package.json
~~~

## 9. Fluxos e responsabilidades

### Gateway — terminal-server.ts

- Inicializa a API em loopback.
- Carrega certificado e chave TLS.
- Aceita clientes no gateway público.
- Limita sessões concorrentes e novas conexões por IP.
- Identifica o shell OpenSSL, o protocolo RPC do cliente local ou a sessão PTY de um cliente legado.
- Limita o RPC a métodos e rotas da API interna; não funciona como proxy HTTP arbitrário.
- Fecha os recursos da sessão ao desconectar ou atingir o limite de inatividade.

### Modo básico — terminal/openssl-shell.ts

- Recebe comandos linha a linha.
- Faz o parsing de argumentos e aspas.
- Mantém o token apenas na memória daquela conexão.
- Chama a API interna e formata as respostas.
- Não introduz um handshake JSON privado entre o cliente OpenSSL e o gateway.

### Modo interativo — cli/connect.mjs e cli/finterm.mjs

- **connect.mjs** valida os argumentos e inicia a aplicação local.
- **finterm.mjs** desenha a TUI, interpreta as teclas e implementa login, cadastro, formulários, seleção e atalhos no computador do usuário.
- **format.mjs** contém os componentes visuais compartilhados.
- A conexão TLS usa mensagens JSON delimitadas por linha. O cliente mantém identificadores de requisição para associar cada resposta à operação correspondente.
- A navegação, a digitação e a atualização dos campos são locais; apenas autenticação, leitura de dados e gravação de alterações atravessam a rede.
- A TUI mantém uma sessão local em **~/.finterm-session.json** no computador cliente. O JWT tem validade de até 72 horas.
- A ponte PTY permanece disponível para compatibilidade com clientes interativos antigos.

### API — server.ts

Rotas principais:

| Método | Rota | Finalidade |
|---|---|---|
| POST | /api/v1/auth/register | Cadastro e conta inicial. |
| POST | /api/v1/auth/login | Autenticação. |
| GET | /api/v1/dashboard | Resumo, contas, lançamentos e orçamentos. |
| POST | /api/v1/accounts | Criar conta. |
| DELETE | /api/v1/accounts/:id | Excluir conta e lançamentos associados. |
| POST | /api/v1/transactions | Criar lançamento. |
| DELETE | /api/v1/transactions/:id | Excluir lançamento e ajustar o saldo. |
| POST | /api/v1/budgets | Criar ou atualizar limite por categoria. |
| GET | /api/v1/health | Verificar disponibilidade da API. |

As rotas financeiras exigem token Bearer válido.

## 10. Testes e qualidade

Execute os comandos a partir da raiz do repositório.

Testes:

~~~bash
npm test
~~~

TypeScript e ESLint:

~~~bash
npm run lint
~~~

Build do frontend:

~~~bash
npm run build
~~~

A suíte de integração do gateway exercita o fluxo TLS, incluindo o cliente OpenSSL real e a seleção da experiência interativa. Ao alterar a negociação de modo, o protocolo de terminal, o armazenamento ou os comandos, atualize os testes correspondentes.

## 11. Checklist antes de publicar

- [ ] Node.js e Python estão nas versões exigidas.
- [ ] Certificado confiável corresponde ao hostname público.
- [ ] Clientes não precisam usar **--insecure**.
- [ ] Túnel TCP aponta para a porta local 8443.
- [ ] Porta 3000 não está exposta publicamente.
- [ ] Segredo JWT é estável e protegido.
- [ ] Diretório **data/** tem armazenamento persistente.
- [ ] Backups de dados e segredo JWT estão configurados.
- [ ] Chave TLS não está no Git.
- [ ] **npm test**, **npm run lint** e **npm run build** foram executados.
- [ ] Limites de conexão e timeout foram revisados para o ambiente.

---

A arquitetura foi pensada para manter o uso simples sem misturar o cliente com o servidor: o terminal do usuário é a interface; o gateway TLS é a porta de entrada; a API e os dados permanecem no ambiente remoto.
