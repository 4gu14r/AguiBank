package com.hub.server;

import com.hub.controller.AuthenticationClient;
import com.hub.controller.RegistrationClient;
import com.hub.model.SessaoCliente;
import com.hub.model.Transacao;
import com.hub.service.ContaBancariaService;
import com.hub.service.TransacaoService;
import org.springframework.context.ApplicationContext;

import javax.net.ssl.SSLSocket;
import java.io.*;
import java.math.BigDecimal;
import java.util.List;

/**
 * Gerencia a sessão de um único cliente conectado via SSL.
 * Cada conexão ganha sua própria instância, com SessaoCliente isolada.
 * Roda em uma Virtual Thread para máxima escalabilidade.
 */
public class ClientHandler implements Runnable {

    private static final char CARACTERE_LINHA  = '=';
    private static final char CARACTERE_LINHA2 = '-';

    private final SSLSocket socket;
    private final BufferedReader in;
    private final PrintWriter out;
    private final ApplicationContext context;
    private final SessaoCliente sessao = new SessaoCliente();

    // Começamos com uma largura padrão segura
    private int larguraTerminal = 80;

    public ClientHandler(SSLSocket socket, ApplicationContext context) throws IOException {
        this.socket  = socket;
        this.context = context;
        // Definimos um timeout de leitura curto para os comandos ANSI não travarem o stream
        this.socket.setSoTimeout(50);
        this.in  = new BufferedReader(new InputStreamReader(socket.getInputStream()));
        this.out = new PrintWriter(new BufferedWriter(new OutputStreamWriter(socket.getOutputStream())), true);
    }

    @Override
    public void run() {
        try {
            // Pequena pausa técnica para o OpenSSL terminar de renderizar o Handshake na sua máquina
            Thread.sleep(150);

            // Restaura o timeout para infinito antes de entrar nos menus
            this.socket.setSoTimeout(0);

            menuInicial();
        } catch (IOException e) {
            System.err.printf("[-] Erro na conexão %s: %s%n", socket.getInetAddress(), e.getMessage());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            fechar();
        }
    }

    // =========================================================
    //  MENUS DO SISTEMA
    // =========================================================

    private void menuInicial() throws IOException {
        while (true) {
            limparEAtualizarTerminal();
            
            desenharLinhaPrincipal();
            printlnCentralizado("Bem-vindo ao AguiBank Terminal!");
            desenharLinhaPrincipal();
            println("  1. Cadastrar");
            println("  2. Login");
            println("  3. Sair");
            desenharLinhaPrincipal();
            print("Opção: ");

            switch (ler()) {
                case "1" -> cadastrar();
                case "2" -> { if (login()) menuPrincipal(); }
                case "3" -> { println("\nAté logo!\n"); return; }
                default  -> { println("✗ Opção inválida."); pausar(); }
            }
        }
    }

    private void menuPrincipal() throws IOException {
        ContaBancariaService contaService = context.getBean(ContaBancariaService.class);
        TransacaoService transacaoService = context.getBean(TransacaoService.class);

        while (sessao.isAutenticado()) {
            limparEAtualizarTerminal();

            desenharLinhaPrincipal();
            printlnCentralizado("MENU PRINCIPAL - AGUIBANK");
            desenharLinhaPrincipal();
            println("  1. Consultar Saldo");
            println("  2. Extrato Bancário");
            println("  3. Saque");
            println("  4. Transferência");
            println("  5. Depósito");
            println("  6. Sair da conta");
            desenharLinhaPrincipal();
            print("Opção: ");

            switch (ler()) {
                case "1" -> consultarSaldo(contaService);
                case "2" -> extrato(contaService, transacaoService);
                case "3" -> saque(contaService, transacaoService);
                case "4" -> transferencia(contaService, transacaoService);
                case "5" -> deposito(contaService, transacaoService);
                case "6" -> { 
                    sessao.encerrarSessao(); 
                    limparEAtualizarTerminal();
                    println("\nSessão encerrada com sucesso.\n"); 
                    pausar();
                    return; 
                }
                default  -> { println("✗ Opção inválida."); pausar(); }
            }
        }
    }

    // =========================================================
    //  FLUXOS DE AUTENTICAÇÃO
    // =========================================================

    private void cadastrar() throws IOException {
        limparEAtualizarTerminal();
        desenharLinhaPrincipal();
        printlnCentralizado("CADASTRO");
        desenharLinhaSecundaria();

        print("Nome: ");  String nome  = ler();
        print("Email: "); String email = ler();
        print("Senha: "); String senha = ler();

        if (nome.isEmpty() || email.isEmpty() || senha.isEmpty()) {
            println("\n✗ Cadastro cancelado: campos não podem ser vazios.");
            pausar();
            return;
        }

        println("\nProcessando cadastro...");
        RegistrationClient rc = context.getBean(RegistrationClient.class);
        println(rc.registrarUsuario(email.trim(), senha.trim(), nome.trim()));
        pausar();
    }

    private boolean login() throws IOException {
        limparEAtualizarTerminal();
        desenharLinhaPrincipal();
        printlnCentralizado("LOGIN");
        desenharLinhaSecundaria();

        print("Email: "); String email = ler();
        print("Senha: "); String senha = ler();

        if (email.isEmpty() || senha.isEmpty()) {
            println("\n✗ Login cancelado.");
            pausar();
            return false;
        }

        println("\nAutenticando...");
        AuthenticationClient ac = context.getBean(AuthenticationClient.class);
        boolean ok = ac.autenticar(email.trim(), senha.trim(), sessao);

        if (ok) {
            limparEAtualizarTerminal();
            desenharLinhaPrincipal();
            printlnCentralizado("✓ Login realizado com sucesso!");
            desenharLinhaPrincipal();
        } else {
            println("✗ Email ou senha inválidos.");
        }
        pausar();
        return ok;
    }

    // =========================================================
    //  OPERAÇÕES BANCÁRIAS RESPONSIVAS
    // =========================================================

    private void consultarSaldo(ContaBancariaService contaService) {
        limparEAtualizarTerminal();
        try {
            BigDecimal saldo = contaService.consultarSaldo(sessao.getUserId());
            desenharLinhaPrincipal();
            printlnCentralizado("SALDO ATUAL");
            desenharLinhaSecundaria();
            printlnCentralizado(String.format("R$ %.2f", saldo));
            desenharLinhaPrincipal();
        } catch (Exception e) {
            println("✗ Erro ao consultar saldo: " + e.getMessage());
        }
        pausar();
    }

    private void extrato(ContaBancariaService contaService, TransacaoService transacaoService) {
        limparEAtualizarTerminal();
        try {
            Long conta = contaService.getNumConta(sessao.getUserId());
            List<Transacao> transacoes = transacaoService.extratoBancario(conta);

            desenharLinhaPrincipal();
            printlnCentralizado("EXTRATO BANCÁRIO");
            desenharLinhaSecundaria();
            
            println(String.format("%-20s %-14s %-12s %-20s %s", "Data/Hora", "Tipo", "Valor", "Descrição", "Saldo"));
            desenharLinhaSecundaria();

            for (Transacao t : transacoes) {
                println(String.format("%-20s %-14s R$%-10.2f %-20s R$%.2f",
                        t.getDataHoraCriacao().toString().substring(0, 19),
                        t.getTipoTransacao(),
                        t.getValor(),
                        t.getDescricao() != null ? t.getDescricao() : "-",
                        t.getSaldoAtual() != null ? t.getSaldoAtual() : BigDecimal.ZERO));
            }
            desenharLinhaPrincipal();

        } catch (RuntimeException e) {
            println("✗ " + e.getMessage());
        }
        pausar();
    }

    private void saque(ContaBancariaService contaService, TransacaoService transacaoService) throws IOException {
        limparEAtualizarTerminal();
        desenharLinhaPrincipal();
        printlnCentralizado("SAQUE BANCÁRIO");
        desenharLinhaSecundaria();
        
        print("Valor do saque (ex: 150.00): R$ ");
        String valorStr = ler();

        try {
            BigDecimal valor = new BigDecimal(valorStr.trim().replace(",", "."));
            if (valor.compareTo(BigDecimal.ZERO) <= 0) {
                println("✗ Valor inválido.");
                pausar();
                return;
            }

            String userId = sessao.getUserId();
            BigDecimal saldoAtual = contaService.consultarSaldo(userId);

            if (valor.compareTo(saldoAtual) > 0) {
                println(String.format("✗ Saldo insuficiente. Saldo atual: R$ %.2f", saldoAtual));
                pausar();
                return;
            }

            BigDecimal novoSaldo = transacaoService.realizarSaque(userId, valor);
            println(String.format("\n✓ Saque de R$ %.2f realizado!\nNovo saldo: R$ %.2f", valor, novoSaldo));

        } catch (NumberFormatException e) {
            println("✗ Valor inválido. Use o formato: 150.00");
        } catch (Exception e) {
            println("✗ Erro ao realizar saque: " + e.getMessage());
        }
        pausar();
    }

    private void transferencia(ContaBancariaService contaService, TransacaoService transacaoService) throws IOException {
        limparEAtualizarTerminal();
        desenharLinhaPrincipal();
        printlnCentralizado("TRANSFERÊNCIA");
        desenharLinhaSecundaria();

        print("Número da conta destino: ");
        String contaDestinoStr = ler();
        print("Valor (ex: 200.00): R$ ");
        String valorStr = ler();

        try {
            Long contaDestino = Long.parseLong(contaDestinoStr.trim());
            BigDecimal valor = new BigDecimal(valorStr.trim().replace(",", "."));

            if (valor.compareTo(BigDecimal.ZERO) <= 0) {
                println("✗ Valor inválido.");
                pausar();
                return;
            }

            BigDecimal novoSaldo = transacaoService.realizarTransferencia(sessao.getUserId(), contaDestino, valor);
            println(String.format("\n✓ Transferência de R$ %.2f realizada!\nNovo saldo: R$ %.2f", valor, novoSaldo));

        } catch (NumberFormatException e) {
            println("✗ Dados inválidos. Verifique a conta e o valor.");
        } catch (Exception e) {
            println("✗ Erro: " + e.getMessage());
        }
        pausar();
    }

    private void deposito(ContaBancariaService contaService, TransacaoService transacaoService) throws IOException {
        limparEAtualizarTerminal();
        desenharLinhaPrincipal();
        printlnCentralizado("DEPÓSITO BANCÁRIO");
        desenharLinhaSecundaria();

        print("Valor do depósito (ex: 500.00): R$ ");
        String valorStr = ler();

        try {
            BigDecimal valor = new BigDecimal(valorStr.trim().replace(",", "."));

            if (valor.compareTo(BigDecimal.ZERO) <= 0) {
                println("✗ Valor inválido.");
                pausar();
                return;
            }

            BigDecimal novoSaldo = transacaoService.realizarDeposito(sessao.getUserId(), valor);
            println(String.format("\n✓ Depósito de R$ %.2f realizado!\nNovo saldo: R$ %.2f", valor, novoSaldo));

        } catch (NumberFormatException e) {
            println("✗ Valor inválido. Use o formato: 500.00");
        } catch (Exception e) {
            println("✗ Erro ao realizar depósito: " + e.getMessage());
        }
        pausar();
    }

    // =========================================================
    //  MÉTODOS DE RENDERIZAÇÃO RESPONSIVA BLINDADOS
    // =========================================================

    private void limparEAtualizarTerminal() {
        try {
            // Ativa um timeout curto temporário no socket para a leitura ANSI não travar o loop
            this.socket.setSoTimeout(30);

            // Envia comando para mover o cursor para a ponta direita inferior extrema e solicita posição
            print("\033[999;999H\033[6n");

            StringBuilder sb = new StringBuilder();
            int c;
            try {
                while ((c = in.read()) != -1) {
                    char caractere = (char) c;
                    if (caractere == 'R') {
                        break;
                    }
                    if (caractere != '\033' && caractere != '[') {
                        sb.append(caractere);
                    }
                }
            } catch (SocketTimeoutException e) {
                // Se der timeout, significa que lemos toda a resposta ANSI disponível sem travar a thread
            }

            String resposta = sb.toString().trim();
            if (resposta.contains(";")) {
                String[] partes = resposta.split(";");
                if (partes.length == 2) {
                    int larguraDetectada = Integer.parseInt(partes[1].trim());
                    if (larguraDetectada > 10) {
                        this.larguraTerminal = larguraDetectada;
                    }
                }
            }
        } catch (Exception e) {
            // Fallback seguro caso falhe completamente
            this.larguraTerminal = 80;
        } finally {
            try {
                // Restaura o modo bloqueante infinito para o usuário digitar dados nos formulários sem pressa
                this.socket.setSoTimeout(0);
            } catch (Exception ignored) {}
            
            // Limpa a tela de fato e joga o cursor de volta para o topo (Home)
            print("\033[2J\033[H");
        }
    }

    private void desenharLinhaPrincipal() {
        println(String.valueOf(CARACTERE_LINHA).repeat(larguraTerminal));
    }

    private void desenharLinhaSecundaria() {
        println(String.valueOf(CARACTERE_LINHA2).repeat(larguraTerminal));
    }

    private void printlnCentralizado(String texto) {
        if (texto.length() >= larguraTerminal) {
            println(texto);
            return;
        }
        int espacos = (larguraTerminal - texto.length()) / 2;
        println(" ".repeat(espacos) + texto);
    }

    private void pausar() {
        println("\nPressione ENTER para continuar...");
        try {
            in.readLine();
        } catch (IOException ignored) {}
    }

    // =========================================================
    //  UTILITÁRIOS DE E/S
    // =========================================================

    private void println(String msg) { out.println(msg); }
    private void print(String msg)   { out.print(msg); out.flush(); }

    private String ler() throws IOException {
        String linha = in.readLine();
        if (linha == null) throw new IOException("Conexão encerrada pelo cliente.");
        return linha.trim();
    }

    private void fechar() {
        try {
            if (in != null)  in.close();
            if (out != null) out.close();
            if (socket != null && !socket.isClosed()) socket.close();
            System.out.printf("[-] Conexão encerrada: %s%n", socket.getInetAddress());
        } catch (IOException ignored) {}
    }
}