# ESOF401 – Configuration Explanations

Student: Ömer Faruk Ölünk (20222022425)

## Step a – Health, metrics and JSON logs (Spring Boot backend)

### `backend/pom.xml` (3 new dependencies)

| Dependency | Why |
|---|---|
| `spring-boot-starter-actuator` | Adds ready-made operational endpoints such as `health` and `prometheus`. |
| `micrometer-registry-prometheus` | Micrometer collects metrics (JVM memory, HTTP requests, response times). This registry formats them as Prometheus text so Prometheus can scrape them. |
| `logstash-logback-encoder` (8.1) | A Logback encoder that writes each log line as one JSON object. Loki and Grafana can then filter by fields such as `level`. |

Actuator and Micrometer versions come from the Spring Boot parent. The encoder is not managed by Spring Boot, so its version is set explicitly.

### `backend/src/main/resources/application.properties`

```properties
management.endpoints.web.base-path=/
management.endpoints.web.exposure.include=health,prometheus
management.endpoints.web.path-mapping.prometheus=metrics
management.health.mail.enabled=false
```

- `base-path=/`: Actuator endpoints normally live under `/actuator/...`. With `/`, health is served at `/health` instead of `/actuator/health`.
- `exposure.include=health,prometheus`: only these two endpoints are published over HTTP. Others (env, beans, …) stay hidden, which is safer.
- `path-mapping.prometheus=metrics`: the Prometheus endpoint would be `/prometheus`. This renames it to `/metrics`, the path the assignment asks for.
- `health.mail.enabled=false`: the app has mail settings, but no mail server runs locally or in Docker. Without this line the mail health check would fail and `/health` would report `DOWN` (HTTP 503). The database check stays on, so `/health` still shows whether PostgreSQL is reachable.

### `backend/src/main/java/com/classbridge/security/SecurityConfig.java`

```java
.requestMatchers(HttpMethod.GET, "/health").permitAll()
.requestMatchers(HttpMethod.GET, "/metrics").permitAll()
```

All requests need a JWT by default (`anyRequest().authenticated()`). Docker healthchecks and Prometheus have no token, so these two read-only GET paths are opened. No other rule was changed.

### `backend/src/main/resources/logback-spring.xml`

```xml
<appender name="JSON_CONSOLE" class="ch.qos.logback.core.ConsoleAppender">
    <encoder class="net.logstash.logback.encoder.LogstashEncoder">
        <customFields>{"student_id":"${STUDENT_ID:-unknown}"}</customFields>
    </encoder>
</appender>
<root level="INFO"> <appender-ref ref="JSON_CONSOLE"/> </root>
```

- Spring Boot loads `logback-spring.xml` automatically and it replaces the default text log format.
- `ConsoleAppender`: logs go to stdout. In Docker, stdout is the container log, which Alloy will read and send to Loki (step d).
- `LogstashEncoder`: each line is JSON with fields such as `@timestamp`, `level`, `logger_name`, `message` and `stack_trace`.
- `customFields`: adds `student_id` to every line. `${STUDENT_ID:-unknown}` reads the `STUDENT_ID` environment variable and uses `unknown` if it is not set. This puts my student ID in the log evidence.
- `root level="INFO"`: INFO, WARN and ERROR are written; DEBUG and TRACE are not.

Example line:

```json
{"@timestamp":"...","@version":"1","message":"Login failed: wrong password username=demo","logger_name":"com.classbridge.controller.AuthController","thread_name":"...","level":"WARN","level_value":30000,"student_id":"20222022425"}
```

### `AuthController` log lines

| Case | Level | Message |
|---|---|---|
| Unknown username | WARN | `Login failed: unknown username={}` |
| Inactive account | WARN | `Login failed: inactive account username={}` |
| Wrong password | WARN | `Login failed: wrong password username={}` |
| Success | INFO | `Login succeeded: userId={} role={}` |

- The password and the JWT token are never logged. The username is logged only on failure (approved in the plan).
- `{}` placeholders (SLF4J) build the message only when the level is enabled.
- The HTTP responses (401 / 200 + token) are unchanged.
- ERROR-level lines already come from Spring and Tomcat when a request throws an unhandled exception (with `stack_trace` in the JSON).

### `backend/src/test/java/com/classbridge/ObservabilityEndpointsTests.java`

- `@SpringBootTest` starts the full application; `@AutoConfigureMockMvc` lets the test send HTTP requests without opening a real port. In Spring Boot 4 this annotation lives in `org.springframework.boot.webmvc.test.autoconfigure`.
- `healthEndpointReturnsUp`: `GET /health` returns 200 and `{"status":"UP"}`, with no token.
- `metricsEndpointReturnsPrometheusText`: `GET /metrics` returns 200 and contains `jvm_memory_used_bytes`, a standard Micrometer metric.
- Like the existing `contextLoads` test, these need PostgreSQL and `JWT_SECRET`. The CI pipeline (step e) will provide both.

## Step b – Docker packaging (postgres + backend)

In this step Compose has only two services. Prometheus, Grafana, Loki and Alloy come in later steps.

### `backend/Dockerfile`

```dockerfile
FROM maven:3.10.0-eclipse-temurin-17 AS build
WORKDIR /build
COPY pom.xml .
RUN mvn -B dependency:go-offline
COPY src ./src
RUN mvn -B package -DskipTests

FROM eclipse-temurin:17.0.21.1_2-jre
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
```

**Multi-stage build.** The file has two `FROM` lines. The first stage (`build`) has Maven and the full JDK and produces the jar. The second stage starts from a clean JRE image and copies only the jar with `COPY --from=build`. Maven, the source code and the downloaded libraries stay in the first stage, so the final image is smaller and contains less software that could have security problems.

**Explicit versions.** `maven:3.10.0-eclipse-temurin-17` uses the same Maven version as the project's wrapper (`.mvn/wrapper/maven-wrapper.properties`), so the image build matches a local `./mvnw` build. `eclipse-temurin:17.0.21.1_2-jre` is the exact Java version. Without `latest`, the same Dockerfile gives the same result later.

**Maven dependency caching.** Docker caches each instruction as a layer and reuses it if its inputs did not change. `pom.xml` is copied alone and `mvn dependency:go-offline` downloads the libraries. Only after that is `src` copied. If I change Java code but not `pom.xml`, Docker reuses the dependency layer and does not download everything again. (Checked: on a second build both Maven steps showed `CACHED`.)

**`-DskipTests`.** The tests start the full application and need PostgreSQL and `JWT_SECRET`. These are not available during `docker build`. The tests run in the CI pipeline (step e) with a PostgreSQL service container.

**JDK vs JRE.** The JDK (Java Development Kit) has the compiler (`javac`) and other tools needed to build. The JRE (Java Runtime Environment) can only run compiled code. The running container only needs the JRE.

**Non-root user.** By default a container runs as `root`. `groupadd`/`useradd --system` create a system user `app` without a home directory, and `USER app` makes the application run as that user. If someone attacks the application, they get a user with limited rights. `app.jar` stays owned by root, so the application cannot change its own jar.

**Attachment directory.** `/data/attachments` is created in the image and owned by `app` (`chown`). `chmod 750` means: the owner can read, write and enter; the group can read and enter; others have no access. When Compose mounts an empty named volume there for the first time, Docker copies the directory's owner and permissions into the volume, so `app` can write to it.

**`EXPOSE 8080`.** Documents the port the application listens on. It does not publish the port; Compose does that with `ports:`.

**`ENTRYPOINT ["java", "-jar", "/app/app.jar"]`.** Exec form (JSON array): Java runs directly as process 1, without a shell in between. Then `docker stop` sends the stop signal straight to Java and Spring Boot shuts down cleanly.

**No secrets in the image.** The Dockerfile has no passwords or keys. They are given at run time as environment variables.

### `backend/.dockerignore`

The build context is the set of files Docker sends to the builder. `.dockerignore` removes `target/`, `.git`, IDE files, `.env`/`.env.*`/`*.secret` and logs from it. Checked: only `.mvn`, `mvnw`, `mvnw.cmd`, `pom.xml` and `src` enter the context (about 650 KB instead of the 67 MB jar in `target/`). Local secret files can never be copied into an image by mistake.

### `docker-compose.yml`

**Docker networking and service names.** Compose creates one network for the project. Each service can reach the others by its service name. So the backend uses `DB_URL: jdbc:postgresql://postgres:5432/classbridge` – `postgres` is the service name, not `localhost`. Inside a container, `localhost` means the container itself.

**PostgreSQL port not published.** The `postgres` service has no `ports:`. Only containers in the Compose network can connect. This also avoids a clash with my Windows PostgreSQL (5432) and the `cb-test-pg` container (5433).

**`ports: "8080:8080"`** on the backend: `host port:container port`. The browser and the traffic script reach the API at `http://localhost:8080`.

**Named volumes.**

```yaml
volumes:
  - postgres-data:/var/lib/postgresql/data   # postgres
  - attachments:/data/attachments            # backend
```

A named volume is storage managed by Docker that lives outside the container. If the container is removed and created again (`docker compose down` / `up`), the database and uploaded files remain. Only `docker compose down -v` deletes them. These volumes are new and only for this project; no existing database or volume is used.

**Environment variable substitution.** Compose reads the `.env` file next to `docker-compose.yml` and replaces `${...}`:

- `${DB_PASSWORD:?DB_PASSWORD is not set...}` – required. If it is missing or empty, Compose stops with this message before starting anything.
- `${BOOTSTRAP_SUPERADMIN_USERNAME:-}` – optional. If it is missing, an empty string is used. The application skips the Superadmin bootstrap when it is empty.
- `$${POSTGRES_USER}` in the healthcheck – `$$` escapes the `$`, so Compose does not replace it; the shell inside the container reads the container's own variable.

`POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` are read by the postgres image only on the first start, when the data volume is empty, to create the user and the database.

**Healthchecks.**

```yaml
# postgres
test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
# backend
test: ["CMD", "curl", "-fsS", "-o", "/dev/null", "http://localhost:8080/health"]
```

Docker runs the test command inside the container every `interval`. Exit code 0 means healthy. After `retries` failures in a row the container is `unhealthy`. `pg_isready` comes with the postgres image. For the backend, `curl` was checked to exist in the JRE image (`command -v curl` → `/usr/bin/curl`). `-f` makes curl fail on HTTP errors, so `/health` returning 503 (`DOWN`) makes the check fail. `start_period: 90s` gives Spring Boot and the Flyway migrations time to start; failures during this time are not counted.

**`depends_on` with `condition: service_healthy`.** Compose starts the backend only after the postgres healthcheck passes. Without the condition, Compose would only wait until the postgres container is started, not until it accepts connections, and Flyway could fail.

**`restart: unless-stopped`.** If a container crashes or Docker Desktop restarts, Docker starts it again. If I stop it myself with `docker compose stop`, it stays stopped.

**`image: classbridge-backend:local`.** The name given to the image that `build: ./backend` creates, so it is easy to find with `docker images`.

### `.env.example`

A template with placeholders for every variable Compose needs. I copy it to `.env` and fill in real values. `.env` is ignored by Git (`.gitignore` line `.env`), `.env.example` is not (`!.env.example`). `JWT_SECRET` must be a Base64-encoded random key of at least 32 bytes; the application checks this at startup.

Generating a JWT secret in PowerShell without printing it:

```powershell
$b = New-Object byte[] 48
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($b); $rng.Dispose()
$jwt = [Convert]::ToBase64String($b)   # 48 random bytes -> 64 Base64 characters
```

### Step b verification (manual run with my real `.env`)

| Check | Result |
|---|---|
| `docker compose config --quiet` | Exit code 0 |
| Cached image build | 1.8 seconds (Maven layers reused) |
| `docker compose up -d --build` | Dedicated Compose network and the named volumes `postgres-data` and `attachments` created |
| Container health (`docker compose ps`) | Both `postgres` (`pg_isready`) and `backend` (`curl /health`) reached `healthy` |
| Spring Boot startup | Started in 8.354 seconds |
| Flyway | 27 migrations applied; schema now at version 28 |
| Database connection | `jdbc:postgresql://postgres:5432/classbridge` (service name, inside the Compose network) |
| `GET /health` | `{"status":"UP"}` |
| Superadmin bootstrap | "Superadmin account successfully bootstrapped." |
| JSON logs | Every line contains `student_id` = `20222022425` |
| Container user | `app`, UID 999 (not root) |
| Attachment volume write test | `WRITE-OK` |
| `GET /metrics` | Contains `jvm_memory_used_bytes` |
| `.env` | Ignored by Git (`git check-ignore .env`) |

Result: both services start in the right order (backend waits for the healthy database). The backend runs as a non-root user and can write to its volume. Health, metrics and JSON logs work inside Docker.
