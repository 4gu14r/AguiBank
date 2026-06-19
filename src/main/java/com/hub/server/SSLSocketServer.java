package com.hub.server;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.ApplicationContext;
import org.springframework.stereotype.Component;

import javax.net.ssl.*;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.KeyStore;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@Component
public class SSLSocketServer implements CommandLineRunner {

    @Value("${server.ssl.port:8443}")
    private int sslPort;

    @Value("${server.ssl.key-store}")
    private String keyStorePath;

    @Value("${server.ssl.key-store-password}")
    private String keyStorePassword;

    @Value("${server.ssl.key-password}")
    private String keyPassword;

    @Autowired
    private ApplicationContext context;

    private SSLServerSocket serverSocket;
    private ExecutorService executor;

    @Override
    public void run(String... args) throws Exception {
        // Virtual Threads (Java 21): escalabilidade para milhões de conexões
        // com consumo mínimo de memória comparado a threads tradicionais.
        executor = Executors.newVirtualThreadPerTaskExecutor();

        System.out.println("===========================================");
        System.out.println("       AguiBank - SSL Socket Server        ");
        System.out.println("===========================================");
        System.out.println("Carregando certificado SSL...");

        iniciarServidor();
    }

    private void iniciarServidor() throws Exception {
        // Carregar keystore com o certificado
        KeyStore keyStore = KeyStore.getInstance("PKCS12");
        try (InputStream ks = new FileInputStream(keyStorePath)) {
            keyStore.load(ks, keyStorePassword.toCharArray());
        }

        KeyManagerFactory kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        kmf.init(keyStore, keyPassword.toCharArray());

        SSLContext sslContext = SSLContext.getInstance("TLS");
        sslContext.init(kmf.getKeyManagers(), null, null);

        SSLServerSocketFactory factory = sslContext.getServerSocketFactory();
        serverSocket = (SSLServerSocket) factory.createServerSocket(sslPort);
        serverSocket.setEnabledProtocols(new String[]{"TLSv1.2", "TLSv1.3"});

        System.out.println("✓ Certificado SSL carregado.");
        System.out.println("✓ Servidor aguardando conexões na porta " + sslPort + ".");
        System.out.println("===========================================");
        System.out.println("Para conectar:");
        System.out.println("  openssl s_client -connect <ip>:" + sslPort);
        System.out.println("===========================================\n");

        // Loop principal de aceitação de conexões
        while (!serverSocket.isClosed()) {
            try {
                SSLSocket clientSocket = (SSLSocket) serverSocket.accept();
                System.out.printf("[+] Nova conexão: %s%n", clientSocket.getInetAddress());
                executor.execute(new ClientHandler(clientSocket, context));
            } catch (IOException e) {
                if (!serverSocket.isClosed()) {
                    System.err.println("Erro ao aceitar conexão: " + e.getMessage());
                }
            }
        }
    }

    public void shutdown() {
        try {
            if (serverSocket != null) serverSocket.close();
            if (executor != null) executor.shutdown();
        } catch (IOException e) {
            System.err.println("Erro ao encerrar servidor: " + e.getMessage());
        }
    }
}