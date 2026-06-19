package com.hub.controller;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hub.service.ContaBancariaService;

@Component
public class RegistrationClient {

    @Value("${SUPABASE_URL}")
    private String supabaseUrl;

    @Value("${SUPABASE_API_KEY}")
    private String supabaseApiKey;

    @Autowired
    private ContaBancariaService contaBancariaService;

    private final ObjectMapper mapper = new ObjectMapper();

    /**
     * Registra um novo usuário no Supabase e cria sua conta bancária.
     *
     * @param email Email do usuário.
     * @param senha Senha do usuário.
     * @param nome  Nome de exibição.
     * @return Mensagem de resultado para enviar ao terminal do usuário.
     */
    public String registrarUsuario(String email, String senha, String nome) {
        try {
            String url = supabaseUrl + "/auth/v1/signup";
            
            // Ajustado para o padrão correto das novas chaves: user_metadata e display_name
            String body = String.format(
                    "{\"email\":\"%s\", \"password\":\"%s\", \"user_metadata\":{\"display_name\":\"%s\"}}",
                    email, senha, nome
            );

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .header("Content-Type", "application/json")
                    // 1. Mantém o apikey
                    .header("apikey", supabaseApiKey)
                    // 2. OBRIGATÓRIO NAS NOVAS CHAVES: Enviar a chave também como Bearer Token
                    .header("Authorization", "Bearer " + supabaseApiKey)
                    // 3. OBRIGATÓRIO: Identificar o cliente para a API do Supabase
                    .header("X-Client-Info", "supabase-java")
                    .POST(HttpRequest.BodyPublishers.ofString(body))
                    .build();

            HttpResponse<String> response = HttpClient.newHttpClient()
                    .send(request, HttpResponse.BodyHandlers.ofString());

            int status = response.statusCode();
            if (status == 200 || status == 201) {
                JsonNode root = mapper.readTree(response.body());
                String userId = root.path("user").path("id").asText();
                contaBancariaService.criarContaParaUsuario(userId);
                return "✓ Cadastro realizado com sucesso! Já pode fazer login.";
            } else {
                // Adicionado um print temporário no log do docker para você ver o motivo exato se falhar
                System.out.println("DEBUG SUPABASE RESPOSTA: " + response.body());
                return "✗ Erro no cadastro (status " + status + "). Verifique os dados e tente novamente.";
            }

        } catch (IOException | InterruptedException e) {
            Thread.currentThread().interrupt();
            return "✗ Erro de conexão ao realizar cadastro.";
        }
    }
}