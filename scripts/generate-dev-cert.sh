#!/usr/bin/env sh
set -eu

if ! command -v openssl >/dev/null 2>&1; then
  echo "OpenSSL is required. Install it first (Alpine: apk add openssl)." >&2
  exit 1
fi

mkdir -p certs
openssl req -x509 -newkey rsa:2048 -sha256 -nodes \
  -keyout certs/key.pem \
  -out certs/cert.pem \
  -days 30 \
  -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost"

chmod 600 certs/key.pem
chmod 644 certs/cert.pem

echo "Development TLS certificate created in certs/."
echo "This self-signed certificate is for testing only."
