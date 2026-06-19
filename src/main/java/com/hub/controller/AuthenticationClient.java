package com.hub.controller;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hub.model.SessaoCliente;

@Component
public class AuthenticationClient {

    @Value("${supabase.url}")
    private String supabaseUrl;

    @Value("${supabase.apiKey}")
    private String supabaseApiKey;

    private final ObjectMapper mapper = new ObjectMapper();

    /**
     * Autentica o usuário via Supabase e preenche a sessão isolada da conexão.
     * Não usa mais o Singleton Cliente para permitir múltiplos usuários simultâneos.
     *
     * @param email   Email do usuário.
     * @param senha   Senha do usuário.
     * @param sessao  Sessão isolada da conexão atual (por ClientHandler).
     * @return true se autenticado com sucesso.
     */
    public boolean autenticar(String email, String senha, SessaoCliente sessao) {
        try {
            String url = supabaseUrl + "/auth/v1/token?grant_type=password";
            String body = String.format("{\"email\":\"%s\", \"password\":\"%s\"}", email, senha);

            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .header("apikey", supabaseApiKey)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body))
                    .build();

            HttpResponse<String> response = HttpClient.newHttpClient()
                    .send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() == 200) {
                JsonNode json = mapper.readTree(response.body());
                sessao.iniciarSessao(
                        json.get("user").get("id").asText(),
                        json.get("access_token").asText(),
                        json.get("refresh_token").asText()
                );
                return true;
            }

            return false;

        } catch (IOException | InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }
}