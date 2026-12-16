# 📘 FinTerm — Guia do Usuário

Bem-vindo! Este guia foi pensado para quem quer usar o FinTerm sem precisar conhecer sua implementação. Você vai aprender a conectar, entrar na sua conta, navegar pela interface e registrar suas movimentações.

## 1. Conheça o FinTerm

O FinTerm é um organizador financeiro pessoal que funciona pelo terminal. Ele permite acompanhar:

- **Saldo total:** soma dos saldos das suas contas.
- **Entradas do mês:** receitas registradas no mês atual.
- **Saídas do mês:** despesas registradas no mês atual.
- **Contas:** carteiras, contas correntes, poupanças e investimentos cadastrados.
- **Lançamentos:** receitas e despesas que você registra.
- **Orçamentos:** limites de gastos por categoria.

O sistema não acessa sua conta bancária nem movimenta dinheiro. Você registra os valores manualmente.

## 2. Escolha como deseja acessar

Há duas experiências. Ambas acessam o mesmo servidor e os mesmos dados.

| Experiência | Você precisa de | O que aparece na tela |
|---|---|---|
| **Interativa (TUI)** | Node.js no computador cliente. | Painéis, formulários e atalhos de teclado. |
| **Básica (OpenSSL)** | OpenSSL no computador cliente. | Um prompt de texto com comandos. |

Você também precisa receber do administrador do servidor o **hostname público** e a **porta pública** do túnel. Nos exemplos abaixo, substitua os valores de demonstração pelos dados do seu ambiente.

---

## 3. Acesso interativo pelo CMD, PowerShell, WSL e outros terminais

A interface interativa agora é executada **no seu próprio computador**. Isso significa que digitar, navegar pelos menus e atualizar os formulários não depende de uma viagem até o servidor a cada tecla. A conexão TLS é usada quando o FinTerm precisa consultar ou gravar dados.

### Antes de começar

Instale o Node.js versão **24.12.0 ou superior** e confirme:

~~~bash
node --version
~~~

O cliente não precisa de npm, de dependências locais ou de uma cópia completa do repositório. Baixe os três arquivos abaixo para a mesma pasta.

### Windows PowerShell

~~~powershell
$ClientDir = "$env:TEMP\finterm"
New-Item -ItemType Directory -Force -Path $ClientDir | Out-Null

Invoke-WebRequest -Uri "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/connect.mjs" -OutFile "$ClientDir\connect.mjs"
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/finterm.mjs" -OutFile "$ClientDir\finterm.mjs"
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/format.mjs" -OutFile "$ClientDir\format.mjs"

node "$ClientDir\connect.mjs" seu-host-publico 13037 --insecure
~~~

### Windows CMD

O CMD usa comandos diferentes do PowerShell. Abra o **Prompt de Comando** e execute:

~~~cmd
mkdir "%TEMP%\finterm" 2>nul

curl.exe -fL "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/connect.mjs" -o "%TEMP%\finterm\connect.mjs"
curl.exe -fL "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/finterm.mjs" -o "%TEMP%\finterm\finterm.mjs"
curl.exe -fL "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/format.mjs" -o "%TEMP%\finterm\format.mjs"

set "FINTERM_HOST=seu-host-publico"
set "FINTERM_PORT=13037"
node "%TEMP%\finterm\connect.mjs" %FINTERM_HOST% %FINTERM_PORT% --insecure
~~~

O CMD dentro do **Windows Terminal** é a opção recomendada. O shell e o emulador de terminal são coisas diferentes: mesmo que o CMD execute o cliente, o terminal precisa oferecer TTY, entrada em modo raw e sequências ANSI/VT. Consoles antigos, painéis de saída de IDE e sessões com entrada/saída redirecionada podem não atender a esses requisitos.

### Linux, macOS e WSL

~~~bash
mkdir -p /tmp/finterm

curl -fsSL "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/connect.mjs" -o /tmp/finterm/connect.mjs
curl -fsSL "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/finterm.mjs" -o /tmp/finterm/finterm.mjs
curl -fsSL "https://raw.githubusercontent.com/4gu14r/AguiBank/main/cli/format.mjs" -o /tmp/finterm/format.mjs

node /tmp/finterm/connect.mjs seu-host-publico 13037 --insecure
~~~

### Certificado e atualização do cliente

O parâmetro **--insecure** aceita o certificado autoassinado usado no ambiente de desenvolvimento. A conexão continua usando TLS, mas a identidade do servidor não é validada. Em uma instalação com certificado confiável e válido para o hostname público, retire **--insecure**.

Para atualizar o cliente, baixe novamente os três arquivos para a mesma pasta e execute o comando de conexão outra vez.

### Entrar ou criar uma conta

Ao conectar, você verá a tela de acesso:

- Use **Tab** para alternar entre os campos.
- Use **Enter** para avançar e confirmar.
- Use **F2** para alternar entre login e cadastro.
- No cadastro, informe nome, e-mail e senha.
- A senha aparece mascarada na tela.

A senha deve ter pelo menos **8 bytes** e no máximo **72 bytes**. O e-mail precisa ser válido.

Como a interface é desenhada localmente, os caracteres digitados e as mudanças de foco aparecem imediatamente. A rede é usada ao autenticar, atualizar dados ou salvar alterações.

Após o login, o FinTerm pode salvar um token de sessão no perfil local do usuário, no arquivo **.finterm-session.json**. Esse token tem validade de até **72 horas**. Não compartilhe esse arquivo nem copie seu conteúdo para outras pessoas. Use **F9** para encerrar a sessão e remover o token salvo naquele computador.

---

## 4. Como navegar pela interface interativa

Depois de entrar, use as teclas abaixo:

| Tecla | O que faz |
|---|---|
| **F1** | Abre a visão geral financeira. |
| **F2** | Mostra os lançamentos. |
| **F3** | Abre o formulário de novo lançamento. |
| **F4** | Abre a área de contas e formulários. |
| **F5** | Atualiza os dados exibidos. |
| **F6** | Alterna entre **DESPESA** e **RECEITA** no formulário de lançamento. |
| **F7** | Mostra os orçamentos por categoria. |
| **F8** | Alterna entre a lista de contas e o formulário de contas. |
| **F9** | Faz logout e remove a sessão salva localmente. |
| **Esc** ou **Ctrl+C** | Fecha a interface. |

### Formulários e seleção

- **Tab** ou **Seta para baixo:** avança para o próximo campo.
- **Shift+Tab:** volta ao campo anterior quando disponível.
- **Seta para cima:** retorna ao campo anterior ou seleciona o item anterior.
- **Setas esquerda/direita:** alternam a conta ou o tipo de conta nos campos correspondentes.
- **Enter:** avança ou salva, conforme o campo.
- **Delete:** exclui o lançamento selecionado ou a conta selecionada.

Na tela de lançamentos, use as setas para selecionar um registro antes de pressionar Delete. Na área de contas, pressione **F8** para focar a lista, selecione a conta com as setas e pressione Delete.

> **Atenção ao excluir:** apagar uma conta também remove os lançamentos associados a ela. O FinTerm não permite excluir a última conta do usuário.

### O que você encontra em cada tela?

**F1 — Visão geral**

Exibe saldo total, receitas e despesas do mês, indicador de uso das entradas, contas e os lançamentos mais recentes.

**F2 — Lançamentos**

Mostra os registros recentes. Você pode navegar pela lista e excluir um lançamento selecionado.

**F3 — Novo lançamento**

Permite registrar uma receita ou despesa. Escolha a conta, preencha categoria, descrição, valor e data. A data inicial é a data atual; você pode editá-la.

**F4 — Contas**

Mostra suas contas e permite criar uma nova conta. Também oferece campos para configurar um limite de orçamento por categoria. Use F8 para alternar entre o formulário e a lista.

**F7 — Orçamentos**

Mostra quanto foi gasto em cada categoria em relação ao limite configurado. As cores ajudam na leitura: verde significa abaixo de 80%, amarelo indica 80% ou mais e vermelho indica limite atingido ou ultrapassado.

---

## 5. Acesso básico pelo OpenSSL

O modo básico é ideal para quem prefere digitar comandos. Ele usa diretamente o **OpenSSL s_client**: não existe um cliente Node intermediário nem um protocolo privado para iniciar a sessão.

### Conecte

No PowerShell, primeiro defina o hostname e a porta pública:

~~~powershell
$FinTermHost = "seu-host-publico"
$FinTermPort = 13037
openssl s_client -connect "$($FinTermHost):$FinTermPort" -servername $FinTermHost -quiet -crlf
~~~

Quando a conexão for aceita, aparecerá o prompt:

~~~text
finterm>
~~~

Digite **help** para ver os comandos disponíveis.

Ao pressionar **Enter** para enviar um comando, o FinTerm limpa a tela imediatamente e mostra o resultado quando o processamento terminar. Esse comportamento visual usa sequências ANSI/VT; em um terminal que não as interpreta, o modo OpenSSL continua podendo funcionar como shell de comandos, mas a limpeza visual pode não ser aplicada.

### Crie sua conta ou entre

Para criar uma conta:

~~~text
register "Seu nome completo" voce@example.com SuaSenhaForte
~~~

Para entrar em uma conta existente:

~~~text
login voce@example.com SuaSenhaForte
~~~

O cadastro cria automaticamente uma conta inicial chamada **Carteira Principal**.

**Atenção à senha:** o OpenSSL protege o tráfego com TLS, mas não desativa o eco local do terminal. Dependendo do terminal, os caracteres digitados no comando de login ou cadastro podem aparecer na tela. Prefira a TUI quando precisar de entrada de senha mascarada.

### Comandos disponíveis

| Comando | Para que serve |
|---|---|
| **help** | Mostra a ajuda. |
| **register "Nome" email senha** | Cria uma conta e inicia a sessão. |
| **login email senha** | Entra em uma conta existente. |
| **logout** | Encerra a sessão atual. |
| **dashboard** | Mostra o resumo financeiro. |
| **accounts** | Lista as contas. |
| **transactions [limite]** | Lista lançamentos recentes. O limite pode ser de 1 a 50; o padrão é 20. |
| **budgets** | Lista os orçamentos. |
| **account add "Nome" [TIPO] [SALDO]** | Cria uma conta. |
| **account delete ID** | Exclui uma conta e seus lançamentos associados. |
| **transaction add ...** | Registra uma receita ou despesa. |
| **transaction delete ID** | Exclui um lançamento. |
| **budget set CATEGORIA LIMITE** | Cria ou atualiza o limite de uma categoria. |
| **quit** | Fecha a conexão. |

### Exemplos práticos

Criar uma conta corrente com saldo inicial:

~~~text
account add "Conta do dia a dia" CORRENTE 500
~~~

Tipos de conta aceitos: **CORRENTE**, **POUPANCA**, **INVESTIMENTO** e **CARTEIRA**. Se o tipo for omitido, o padrão será CORRENTE. Se o saldo for omitido, o padrão será zero.

Registrar uma despesa:

~~~text
transaction add DESPESA 1 Alimentacao "Compra no mercado" 125.90 2026-12-16
~~~

Registrar uma receita:

~~~text
transaction add RECEITA 1 Salario "Pagamento mensal" 3000.00 2026-12-05
~~~

A data é opcional e deve seguir o formato **AAAA-MM-DD**. Se não for informada, o servidor usa a data atual.

Definir um orçamento:

~~~text
budget set Alimentacao 800
~~~

Consultar o resultado:

~~~text
dashboard
transactions 10
budgets
~~~

O identificador da conta aparece no resultado de **accounts**. Use esse ID ao registrar lançamentos.

### Encerrar a conexão

No modo OpenSSL, digite:

~~~text
quit
~~~

O token de autenticação desse modo existe apenas na memória da conexão atual. Ao desconectar e conectar novamente, será necessário fazer login outra vez.

A tela é limpa antes de cada resposta de comando, para que o resultado atual fique em destaque.

---

## 6. Entenda o aviso do certificado

Durante o desenvolvimento, você pode ver uma mensagem parecida com:

~~~text
depth=0 CN=localhost
verify error:num=18:self-signed certificate
~~~

Isso acontece porque o servidor está usando um certificado autoassinado criado para testes, com o nome **localhost**. O aviso não significa que os dados deixaram de ser criptografados; significa que o cliente não consegue validar a identidade do servidor por uma autoridade confiável.

- Na TUI de desenvolvimento, **--insecure** permite continuar sem validar a identidade do certificado.
- No OpenSSL, a mensagem de verificação pode ser exibida sem que a conexão seja encerrada automaticamente.
- Em produção, use um certificado confiável, válido para o hostname público, e habilite a validação do certificado.

Não use a configuração de desenvolvimento como padrão para proteger dados financeiros reais.

---

## 7. Problemas comuns

| O que aparece | O que verificar |
|---|---|
| **node não é reconhecido** | Instale Node.js 24.12+ e abra um novo PowerShell. |
| **npm.ps1 não pode ser carregado** | Para consultar o npm no PowerShell, use **npm.cmd --version**. O cliente TUI remoto não precisa de npm. |
| **unexpected eof / conexão encerrada** | Confira se o servidor está rodando e se o túnel está encaminhando para a porta local 8443. |
| **write:errno=10054** | A conexão foi encerrada pelo outro lado. Verifique o estado do túnel e o log do servidor. |
| **No background daemon / no running sessions** | O túnel está configurado, mas não há sessão ativa. Inicie a conexão do Portwarp. |
| **self-signed certificate** | O servidor está usando um certificado de desenvolvimento. Confira a seção sobre TLS. |
| **FinTerm requires an interactive terminal (TTY)** | Execute a TUI diretamente em um terminal interativo, não por entrada/saída redirecionada. |
| **A TUI não abre no CMD** | Use os comandos específicos do CMD acima e execute-o em um terminal com suporte a ANSI/VT, preferencialmente o Windows Terminal. |

### Antes de pedir ajuda, confirme

1. O servidor FinTerm está iniciado e mostra que o gateway TLS está ouvindo na porta **8443**?
2. O túnel TCP aponta para a porta local **8443**?
3. O Portwarp mostra uma sessão ativa, e não apenas o túnel habilitado com estado **idle**?
4. Você está usando o hostname e a porta pública corretos?

---

## 8. Cuide dos seus dados

O FinTerm guarda os dados financeiros no servidor. No computador da TUI, fica apenas o token local de sessão.

- Não compartilhe senhas, tokens ou o arquivo **.finterm-session.json**.
- Não publique os arquivos da pasta **data/**.
- Faça logout quando terminar em um computador compartilhado.
- Utilize uma senha exclusiva para o FinTerm.
- Em produção, exija um certificado TLS confiável e proteja os arquivos de dados e as cópias de segurança.

Pronto! Você já tem o necessário para acessar o FinTerm tanto pela interface visual quanto pelo modo de comandos. 💙
