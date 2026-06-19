# ==============================================
# Stage 1: Build
# ==============================================
FROM maven:3.9-eclipse-temurin-21 AS builder

WORKDIR /build

# Cache de dependências antes de copiar o código
COPY pom.xml .
RUN mvn dependency:go-offline -q

COPY src ./src
RUN mvn clean package -DskipTests -q

# ==============================================
# Stage 2: Runtime
# ==============================================
FROM eclipse-temurin:21-jre-alpine

# Usuário não-root por segurança
RUN addgroup -g 1001 aguibank \
 && adduser -D -u 1001 -G aguibank aguibank

WORKDIR /app

COPY --from=builder /build/target/*.jar app.jar

# O certificado SSL deve ser gerado antes do build:
# ./generate-ssl-cert.sh
# O diretório ssl/ será montado via volume no docker-compose.
# Se preferir embutir no build, descomente a linha abaixo:
# COPY --chown=aguibank:aguibank ssl ./ssl

RUN chown aguibank:aguibank app.jar
USER aguibank

EXPOSE 8443

ENV JAVA_OPTS="\
  -XX:+UseZGC \
  -XX:MaxGCPauseMillis=50 \
  -Xms256m \
  -Xmx1g"

HEALTHCHECK --interval=30s --timeout=5s --start-period=45s --retries=3 \
  CMD nc -zv localhost 8443 || exit 1

ENTRYPOINT ["sh", "-c", "java $JAVA_OPTS -jar app.jar"]