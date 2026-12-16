# 🌐 Acesso remoto, Portwarp e TLS

Este guia explica como publicar o gateway TLS do FinTerm por um túnel TCP e como diagnosticar a conexão. Para aprender a operar o sistema, consulte o [Guia do Usuário](user-guide.md). Para instalar e desenvolver, consulte o [Guia de Desenvolvimento](development.md).

## 1. Visão rápida

O gateway TLS do FinTerm escuta por padrão em **0.0.0.0:8443**. Os clientes OpenSSL e TUI conectam-se a essa porta através de um hostname e uma porta públicos.

~~~text
Cliente OpenSSL / Cliente TUI
           │
           │ TLS sobre TCP
           ▼
  Hostname:porta pública
           │
           ▼
      Portwarp TCP
           │
           ▼
  Codespace / servidor
           │
           ├── Gateway TLS: 0.0.0.0:8443
           │
           └── API: 127.0.0.1:3000
~~~

O túnel deve encaminhar a porta pública para a porta local **8443**.

**Não exponha a porta 3000.** Ela é a API interna usada pelo próprio gateway.

## 2. Inicialize o servidor

No primeiro terminal do Codespaces ou do host remoto:

~~~bash
cd /workspaces/AguiBank
npm install
npm run tls:generate
npm run dev
~~~

Se o certificado já foi gerado e continua válido para desenvolvimento, não é necessário gerá-lo novamente a cada início. Basta iniciar o servidor:

~~~bash
npm run dev
~~~

A saída deve indicar que o gateway TLS está ouvindo em **0.0.0.0:8443**. Mantenha esse terminal aberto.

## 3. Inicie o túnel Portwarp

Abra um segundo terminal no mesmo Codespace.

Liste os túneis configurados:

~~~bash
pwrp tunnels
~~~

Inicie o túnel configurado (o índice **1** é um exemplo; confirme a posição na listagem):

~~~bash
pwrp connect 1 --detach
~~~

Confirme que existe uma sessão:

~~~bash
pwrp ps --once
~~~

Se necessário, execute:

~~~bash
pwrp doctor
~~~

### Como interpretar o estado

- **enabled:** o túnel está habilitado na configuração.
- **idle:** não há uma sessão ativa encaminhando conexões.
- **sessão ativa:** o Portwarp está conectado e pode encaminhar tráfego para a porta local configurada.

O fato de um túnel aparecer em **pwrp tunnels** não significa, por si só, que ele esteja conectado. Confirme sempre com **pwrp ps --once**.

## 4. Conecte pelo OpenSSL

No computador cliente, use o hostname e a porta pública apresentados pelo Portwarp:

~~~bash
openssl s_client \
  -connect HOST:PUBLIC_PORT \
  -servername HOST \
  -quiet -crlf
~~~

O valor de **-servername** deve ser o hostname público. Não use **localhost** nessa opção quando estiver acessando pelo hostname do túnel.

No PowerShell, por exemplo:

~~~powershell
$FinTermHost = "seu-host-publico"
$FinTermPort = 13037
openssl s_client -connect "$($FinTermHost):$FinTermPort" -servername $FinTermHost -quiet -crlf
~~~

Quando o gateway aceitar a conexão, ele mostrará o banner **FINTERM | BASIC TLS MODE** e o prompt **finterm>**.

Depois de cada comando, o shell limpa a tela antes de mostrar o resultado, mantendo a resposta atual em destaque.

## 5. Conecte pela TUI no Windows, CMD, Linux e WSL

A TUI atual é executada **localmente no seu computador**. Por isso, a digitação, a navegação e a atualização dos campos acontecem sem esperar a rede. A conexão TLS é usada apenas para chamadas à API quando o usuário autentica, consulta ou grava dados.

O cliente é composto por três arquivos e requer Node.js **24.12.0 ou superior**. Não é preciso clonar o projeto, instalar npm ou instalar dependências adicionais.

### PowerShell

~~~powershell
$ClientDir = "$env:TEMP\finterm"
New-Item -ItemType Directory -Force -Path $ClientDir | Out-Null

Invoke-WebRequest -Uri "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/connect.mjs" -OutFile "$ClientDir\connect.mjs"
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/finterm.mjs" -OutFile "$ClientDir\finterm.mjs"
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/format.mjs" -OutFile "$ClientDir\format.mjs"

node "$ClientDir\connect.mjs" seu-host-publico 13037 --insecure
~~~

### CMD

No Prompt de Comando, use a sintaxe própria do CMD:

~~~cmd
mkdir "%TEMP%\finterm" 2>nul
curl.exe -fL "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/connect.mjs" -o "%TEMP%\finterm\connect.mjs"
curl.exe -fL "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/finterm.mjs" -o "%TEMP%\finterm\finterm.mjs"
curl.exe -fL "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/format.mjs" -o "%TEMP%\finterm\format.mjs"

set "FINTERM_HOST=seu-host-publico"
set "FINTERM_PORT=13037"
node "%TEMP%\finterm\connect.mjs" %FINTERM_HOST% %FINTERM_PORT% --insecure
~~~

O CMD dentro do **Windows Terminal** é a opção recomendada. O shell e o emulador de terminal são camadas diferentes: a aplicação precisa de TTY, entrada em modo raw e suporte a ANSI/VT. Consoles antigos, painéis de saída de IDE e sessões com entrada/saída redirecionada podem não oferecer esses recursos. Não existe uma TUI de tela cheia que funcione literalmente em todo programa de terminal; nesses ambientes, use o modo básico OpenSSL.

### Linux, macOS e WSL

~~~bash
mkdir -p /tmp/finterm
curl -fsSL "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/connect.mjs" -o /tmp/finterm/connect.mjs
curl -fsSL "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/finterm.mjs" -o /tmp/finterm/finterm.mjs
curl -fsSL "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/format.mjs" -o /tmp/finterm/format.mjs

node /tmp/finterm/connect.mjs seu-host-publico 13037 --insecure
~~~

A opção **--insecure** aceita o certificado autoassinado do ambiente de desenvolvimento. A conexão continua usando TLS, mas a identidade do servidor não é validada. Em produção, configure um certificado confiável e retire essa opção.

Para atualizar o cliente, baixe novamente os três arquivos na mesma pasta antes de iniciar o FinTerm.

## 6. Certificado de desenvolvimento

O comando **npm run tls:generate** executa o script **scripts/generate-dev-cert.sh** e cria um certificado autoassinado de 30 dias para **localhost**.

É normal que o OpenSSL apresente uma mensagem semelhante a:

~~~text
depth=0 CN=localhost
verify error:num=18:self-signed certificate
~~~

Isso indica que o cliente não confia na autoridade que assinou o certificado (porque ele é autoassinado). A conexão TLS pode continuar, mas a identidade do servidor não está validada.

O cliente TUI também valida certificados por padrão. A opção **--insecure** desativa essa validação para permitir testes com o certificado de desenvolvimento.

### Configuração de produção

Para produção, instale um certificado emitido por uma autoridade confiável, cujo SAN contenha o hostname público usado pelos clientes. Configure:

- **TLS_CERT_PATH:** caminho do certificado/cadeia.
- **TLS_KEY_PATH:** caminho da chave privada correspondente.

Não compartilhe nem versione a chave privada. Conecte a TUI sem **--insecure** e use validação de hostname e cadeia no OpenSSL.

Exemplo de conexão OpenSSL com validação:

~~~bash
openssl s_client \
  -connect HOST:PUBLIC_PORT \
  -servername HOST \
  -CAfile /path/to/trusted-ca.pem \
  -verify_hostname HOST \
  -verify_return_error \
  -quiet -crlf
~~~

## 7. Diagnóstico por sintoma

### O OpenSSL informa que o endereço não foi encontrado

Confirme se você substituiu **HOST** e **PORT** pelos valores reais do Portwarp. Esses nomes nos exemplos são marcadores, não endereços literais.

### Aparece connect:errno ao acessar 127.0.0.1:8443 no Windows

O endereço **127.0.0.1** sempre aponta para a própria máquina onde o comando é executado. Se o servidor está no Codespaces, um teste local executado no PowerShell do Windows não alcança automaticamente a porta do Codespace.

Para testar o gateway dentro do Codespace, execute o OpenSSL no próprio Codespace. Para testar remotamente, use o hostname e a porta públicos do túnel.

### Aparece unexpected eof while reading ou write:errno=10054

O outro lado encerrou a conexão. Verifique nesta ordem:

1. O processo **npm run dev** continua ativo?
2. O gateway está ouvindo na porta local **8443**?
3. O túnel TCP está mapeado para **8443**, não para a API 3000?
4. A sessão do Portwarp está ativa?
5. O hostname e a porta públicos correspondem ao túnel correto?

### O Portwarp informa No background daemon — no running sessions

O túnel está cadastrado, mas não há uma sessão de encaminhamento ativa. Execute **pwrp connect 1 --detach** no Codespace (ajuste o índice conforme a listagem) e confira novamente com **pwrp ps --once**.

### O banner do FinTerm aparece

Se você já vê **FINTERM | BASIC TLS MODE** e **finterm>**, o túnel, a conexão TLS e a seleção do modo básico já funcionaram. Digite **help** para conferir os comandos.

## 8. Regras de exposição

- Publique somente o gateway TLS na porta **8443**.
- Mantenha a API na interface **127.0.0.1**, porta **3000**.
- Use TLS com certificado confiável em produção.
- Não use **--insecure** fora de ambientes controlados de desenvolvimento.
- Mantenha persistentes e protegidos os dados em **data/** e a chave TLS.
