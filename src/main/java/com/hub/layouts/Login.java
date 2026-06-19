package com.hub.layouts;

import java.io.BufferedReader;
import java.io.PrintWriter;
import java.io.IOException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.hub.controller.AuthenticationClient;
import com.hub.model.SessaoCliente;

@Component
public class Login {

    @Autowired
    private AuthenticationClient authClient;

    /**
     * Exibe o formulário de login e processa a autenticação via Socket SSL.
     * * @param out    Fluxo de saída para enviar texto ao terminal do cliente remoto.
     * @param in     Fluxo de entrada para ler o que o cliente digitou no terminal dele.
     * @param sessao Sessão isolada criada para esta conexão específica.
     */

    public Boolean exibirFormulario(PrintWriter out, BufferedReader in, SessaoCliente sessao) throws IOException {
        out.println("\u001B[34m--------------------------------\u001B[0m"); 
        out.println("\u001B[1m            Login               \u001B[0m"); 
        out.println("\u001B[34m--------------------------------\u001B[0m");
        out.flush();

        out.print("\u001B[34mEmail: \u001B[0m");
        out.flush();
        String email = in.readLine();
        
        out.print("\u001B[34mSenha: \u001B[0m");
        out.flush();
        String senha = in.readLine(); 
         
        out.println("\u001B[34m--------------------------------\u001B[0m");
        out.flush();

        return authClient.autenticar(email, senha, sessao);
    }
}