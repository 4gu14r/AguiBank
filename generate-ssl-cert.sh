#!/bin/bash
set -e

SSL_DIR="./ssl"
KEYSTORE="$SSL_DIR/aguibank-keystore.p12"
CERT_PEM="$SSL_DIR/aguibank-cert.pem"
PASSWORD="aguibank2025"
DAYS=3650

mkdir -p "$SSL_DIR"

echo "============================================"
echo "  AguiBank — Gerador de Certificado SSL"
echo "============================================"
read -rp "IP ou domínio do servidor (ex: 192.168.1.10): " HOST

echo ""
echo "Gerando certificado para: $HOST"

keytool -genkeypair \
  -alias aguibank \
  -keyalg RSA \
  -keysize 2048 \
  -storetype PKCS12 \
  -keystore "$KEYSTORE" \
  -validity "$DAYS" \
  -storepass "$PASSWORD" \
  -keypass  "$PASSWORD" \
  -dname "CN=$HOST, OU=AguiBank, O=AguiBank, L=Brasilia, ST=DF, C=BR" \
  -ext "SAN=DNS:$HOST,IP:127.0.0.1"

# Exportar certificado público (para clientes usarem com -CAfile)
keytool -exportcert \
  -alias aguibank \
  -keystore "$KEYSTORE" \
  -storepass "$PASSWORD" \
  -rfc \
  -file "$CERT_PEM"

echo ""
echo "✓ Keystore gerado : $KEYSTORE"
echo "✓ Certificado PEM : $CERT_PEM"
echo ""
echo "============================================"
echo "  Para conectar:"
echo "    openssl s_client -connect $HOST:8443"
echo ""
echo "  Com verificação de certificado:"
echo "    openssl s_client -connect $HOST:8443 -CAfile $CERT_PEM"
echo "============================================"