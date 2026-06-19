package com.hub.model;

/**
 * Representa a sessão de um único usuário conectado via SSL Socket.
 * Diferente de Cliente (Singleton), esta classe é instanciada por conexão,
 * garantindo isolamento entre múltiplos usuários simultâneos.
 */
public class SessaoCliente {

    private String userId;
    private String accessToken;
    private String refreshToken;
    private boolean autenticado;

    public SessaoCliente() {
        this.autenticado = false;
    }

    public void iniciarSessao(String userId, String accessToken, String refreshToken) {
        this.userId = userId;
        this.accessToken = accessToken;
        this.refreshToken = refreshToken;
        this.autenticado = true;
    }

    public void encerrarSessao() {
        this.userId = null;
        this.accessToken = null;
        this.refreshToken = null;
        this.autenticado = false;
    }

    public String getUserId()       { return userId; }
    public String getAccessToken()  { return accessToken; }
    public String getRefreshToken() { return refreshToken; }
    public boolean isAutenticado()  { return autenticado; }
}