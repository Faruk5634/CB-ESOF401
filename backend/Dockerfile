# ---------- Stage 1: build the jar (Maven + JDK 17) ----------
# Maven 3.10.0 is the same version as .mvn/wrapper/maven-wrapper.properties.
FROM maven:3.10.0-eclipse-temurin-17 AS build
WORKDIR /build

# Copy only pom.xml first and download dependencies.
# This layer is cached and reused until pom.xml changes.
COPY pom.xml .
RUN mvn -B dependency:go-offline

# Copy the source code and build the jar.
# Tests are skipped here: they need PostgreSQL and run in CI (step e).
COPY src ./src
RUN mvn -B package -DskipTests

# ---------- Stage 2: run the jar (JRE 17 only) ----------
FROM eclipse-temurin:17.0.21.1_2-jre

# Non-root user and the attachment directory owned by that user.
RUN groupadd --system app \
    && useradd --system --gid app --no-create-home app \
    && mkdir -p /data/attachments \
    && chown -R app:app /data \
    && chmod 750 /data/attachments

WORKDIR /app
COPY --from=build /build/target/classbridge-api-*.jar app.jar

ENV CLASSBRIDGE_ATTACHMENT_STORAGE_DIR=/data/attachments

USER app
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
