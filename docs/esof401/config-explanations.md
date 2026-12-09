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
- ERROR-level lines also come from Spring and Tomcat when a request throws an unhandled exception (with `stack_trace` in the JSON).

**ERROR logging (`RecoveryEmailService`).** The existing `catch` block in `send()` swallowed every failure of the SMTP send and returned `false`, so a delivery failure left no log line at all (the caller then answers HTTP 503). One line was added there:

```java
log.error("Recovery e-mail delivery failed: errorType={}", exception.getClass().getSimpleName());
```

- **Why ERROR:** SMTP is configured but the server could not deliver the e-mail. This is an unexpected server-side or infrastructure failure, not a user mistake. Wrong passwords (401) stay WARN; validation and authorization errors are not logged as ERROR.
- **Why only the exception type:** exception messages and stack traces from mail libraries can contain the SMTP host, user name or the recipient address. The line logs just the class name (for example `MailSendException`); no recipient, code, password, token or SMTP setting. The exception is not passed as a throwable.
- Behavior is unchanged: the method still returns `false` and the HTTP responses are the same. No other controller or service was changed.
- **Verification:** `RecoveryEmailServiceLoggingTests` (plain unit test, mocked mail sender, fictional data, Logback `ListAppender` detached afterwards, no Spring context, database or SMTP) passed on 2026-12-09 (Amazon Corretto 17.0.19): 1 test, 0 failures, 0 errors, 0 skipped, BUILD SUCCESS, test time 1.340 s, Maven total 8.218 s. Observed message: `Recovery e-mail delivery failed: errorType=MailSendException`. Command: `./mvnw --batch-mode -Dtest=RecoveryEmailServiceLoggingTests test` (Java 17). It checks that `send` returns false, exactly one ERROR event is logged, it contains `errorType=MailSendException`, and it contains neither the recipient, the code nor the exception message.
- **Runtime check (2026-12-09):** `docker compose up -d --build --no-deps backend` rebuilt and recreated only the backend (Docker build 18/18 steps, 46.6 s, Maven package step 42.0 s, dependency layer cached). Six services were running, five healthy; `/health` returned UP and the Prometheus target was UP. Regression run `.\scripts\generate-traffic.ps1 -Rounds 1 -DelaySeconds 0 -FailedLogins 1`: 4 successful (login, profile and schools returned 200), 1 expected 401, 0 unexpected errors. In Grafana Explore the recreated backend's logs appeared: INFO `Login succeeded` at 14:28:24.609 and WARN `Login failed` at 14:28:24.848 (local time), both with `student_id=20222022425`. Evidence screenshots 48–51 are kept outside the repository.
- **Observed limitations:** the first Loki `/ready` check returned HTTP 503 and a later check returned `ready` with no restart or change (cause unknown). Alloy logs showed an earlier batch rejected by Loki with HTTP 400 "entry too far behind"; Alloy reported dropping it, and why the old entries were submitted again was not established. A scan of the last 500 Loki lines found no WARN or ERROR messages. No lossless delivery is claimed.
- **Not done:** the full test suite was not rerun (25 tests expected, pending CI), and there is no live ERROR demonstration in Loki. Compose passes no `MAIL_*` variables, so this code path cannot be reached without configuring SMTP, which was deliberately not done.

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

## Step c – Monitoring with Prometheus and Grafana

### Basic ideas

**Monitoring** means collecting numbers about a running system all the time (Is it up? How many requests? How fast? How many errors?), so I can see problems, ideally before users report them.

**Prometheus vs Grafana.**

| | Prometheus | Grafana |
|---|---|---|
| Job | Collects and stores metrics, runs PromQL queries, checks alert rules | Draws dashboards (graphs) |
| Stores data? | Yes (time-series database in `/prometheus`) | No metric data; it asks Prometheus every time |
| URL | http://localhost:9090 | http://localhost:3000 |

**Pull model (scraping).** The backend does not send metrics anywhere. It only shows its current values at `GET /metrics`. Every 15 seconds Prometheus calls this URL ("scrapes" it) and saves the numbers with a timestamp. If the call fails, Prometheus knows the target is down.

**Scrape interval vs evaluation interval.**
- `scrape_interval: 15s` – how often Prometheus collects metrics from targets.
- `evaluation_interval: 15s` – how often Prometheus checks the alert rules.

**Job, target, labels, time series.**
- *Target*: one address that is scraped, here `backend:8080`.
- *Job*: a name for a group of targets with the same purpose, here `classbridge`. Prometheus adds the labels `job="classbridge"` and `instance="backend:8080"` to every scraped metric.
- *Labels*: key/value pairs that describe a value, e.g. `status="200"`, `uri="/api/auth/login"`, `method="POST"`.
- *Time series*: one metric name + one exact set of labels, with a value over time. `http_server_requests_seconds_count{uri="/health",status="200"}` and the same metric with `status="500"` are two different time series.

**Counter vs gauge.**
- *Counter*: only goes up (number of requests, total time). It returns to 0 only when the application restarts. Example: `http_server_requests_seconds_count`.
- *Gauge*: can go up and down (memory in use, active requests). Example: `jvm_memory_used_bytes`.

**`rate()`.** A counter's raw value ("12 345 requests since start") is not very useful. `rate(counter[5m])` looks at the counter values in the last 5 minutes and returns the average increase **per second**. It also handles counter resets: if the value suddenly drops (restart), `rate()` treats it as a new start instead of a negative change.

### Metric names checked on the running backend

I did not guess metric names. I read `http://localhost:8080/metrics` of the running backend (Spring Boot 4.1.1, Micrometer):

```
http_server_requests_seconds_count{error="none",exception="none",method="GET",outcome="SUCCESS",status="200",uri="/health"} 98
http_server_requests_seconds_sum{error="none",exception="none",method="GET",outcome="SUCCESS",status="200",uri="/health"} 0.41386961
```

- `http_server_requests_seconds_count` – number of finished HTTP requests (counter).
- `http_server_requests_seconds_sum` – total time of those requests in **seconds** (counter).
- Labels used: `status` (HTTP code as text), `uri` (route pattern), and `job` added by Prometheus.

### `deploy/prometheus/prometheus.yml`

```yaml
global:
  scrape_interval: 15s
  evaluation_interval: 15s
rule_files:
  - /etc/prometheus/alert-rules.yml
scrape_configs:
  - job_name: classbridge
    metrics_path: /metrics
    static_configs:
      - targets: ["backend:8080"]
```

- `rule_files`: loads the alert rules. The path is inside the container (Compose mounts the file there).
- `metrics_path: /metrics`: the default would be `/metrics` too, but writing it makes clear that this is our renamed Actuator endpoint (step a).
- `backend:8080`: the Compose service name and the container port. Prometheus runs in the same Compose network, so it uses the service name, not `localhost`.

### `deploy/prometheus/alert-rules.yml`

**BackendDown**

```yaml
expr: up{job="classbridge"} == 0
for: 1m
```

Prometheus creates the metric `up` itself for every target: `1` if the last scrape worked, `0` if it failed. The alert is true when the backend cannot be scraped. `for: 1m` means it must stay true for 1 minute, so one slow scrape does not raise an alarm. `severity: critical`.

**HighErrorRate**

```promql
sum(rate(http_server_requests_seconds_count{job="classbridge", uri!~"/health|/metrics", status=~"5.."}[5m]))
/
sum(rate(http_server_requests_seconds_count{job="classbridge", uri!~"/health|/metrics"}[5m]))
> 0.05
```

In simple words: "5xx requests per second" divided by "all requests per second", over the last 5 minutes. If this share is above 5 % (0.05) for 1 minute, the alert fires. `severity: warning`.

- `status=~"5.."`: regular expression – status starts with 5 and has 3 characters (500, 502, 503…). 401 and 403 start with 4, so they are **not** counted.
- `uri!~"/health|/metrics"`: excludes the monitoring endpoints. Docker calls `/health` every 15 s and Prometheus calls `/metrics` every 15 s; counting them would make the error rate look smaller than it really is.
- `sum(...)`: adds all URIs and methods together into one number.
- **No 5xx series yet**: Micrometer creates the `status="500"` series only after the first 500. Before that the top part returns nothing, so the whole expression returns nothing → no alert. That is correct: no errors.
- **No traffic**: both rates are 0, and 0 / 0 is `NaN` (not a number). `NaN > 0.05` is false → no alert. So silence never causes a false alarm.

### `deploy/prometheus/alert-rules.test.yml` (promtool unit tests)

`promtool test rules` feeds synthetic (made-up) time series into the rules and checks the result. No real application errors are needed. The tests check:

1. `up = 0` → BackendDown is not firing after 30 s (still pending), firing after 2 min.
2. `up = 1` → no BackendDown.
3. 10 % 5xx on an API URI plus heavy `/health` traffic → HighErrorRate fires with "10%" (so `/health` is really excluded).
4. Many 401/403 and no 5xx series → no alert.
5. 503 only on `/health` → no alert.
6. No traffic (counters flat) → no alert.
7. Dashboard queries: traffic without 5xx → error rate panel shows `0`; average response time is exactly 100 ms for 6 s total / 60 requests.
8. Dashboard queries: backend down → error rate panel shows nothing (no fake 0); no traffic → average response time shows nothing.

### Alert states

| State | Meaning |
|---|---|
| Inactive | The expression returns nothing; everything is fine. |
| Pending | The expression is true, but not yet for the `for:` time (1 minute). |
| Firing | The expression has been true for at least 1 minute. The alert is active. |

When the condition stops being true, the alert goes back to inactive.

**Why no Alertmanager.** Prometheus itself decides when an alert is pending or firing and shows it on the **Alerts** page (http://localhost:9090/alerts). Alertmanager is a separate program that only *sends notifications* (e-mail, Slack…), groups them and silences them. The assignment needs the alert to be defined and visible, not delivered, so Alertmanager is left out to keep the setup simple (decided in the plan).

### Grafana provisioning

*Provisioning* means Grafana creates its datasources and dashboards from files at startup, instead of me clicking them in the UI. The setup is then repeatable and stored in Git.

**`deploy/grafana/provisioning/datasources/prometheus.yml`**

- `uid: classbridge-prometheus`: a fixed ID. The dashboard JSON refers to this ID, so the link between dashboard and datasource never breaks.
- `url: http://prometheus:9090`: Compose service name of Prometheus.
- `access: proxy`: the Grafana server calls Prometheus; my browser does not need to reach Prometheus directly.
- `isDefault: true`, `editable: false`: default datasource, cannot be changed in the UI.
- `timeInterval: 15s`: tells Grafana the scrape interval, so it does not ask for steps smaller than the data has.

**`deploy/grafana/provisioning/dashboards/dashboards.yml`**

- A *provider* of `type: file` that loads every JSON file in `/etc/grafana/dashboards` into the folder "ClassBridge".
- `disableDeletion: true`, `allowUiUpdates: false`: the JSON file in Git is the only source of truth.

**`deploy/grafana/dashboards/classbridge.json`**

- `title`: "ClassBridge – Ömer Faruk Ölünk (20222022425)". The file is saved as UTF-8 (checked: strict UTF-8 decode works, no BOM), so Turkish letters display correctly.
- `uid: classbridge`: fixed dashboard URL: http://localhost:3000/d/classbridge
- `time: now-1h`: shows the last hour by default. `refresh: 15s`: same as the scrape interval; refreshing faster would show no new data.
- Every query uses datasource UID `classbridge-prometheus`.

### Dashboard PromQL expressions

All three panels use `uri!~"/health|/metrics"` so monitoring requests do not inflate the numbers.

**1. HTTP Request Count**

```promql
sum(http_server_requests_seconds_count{job="classbridge", uri!~"/health|/metrics"})
```

The raw counter, added over all URIs: "how many application requests since the backend started". No `rate()` here, because the panel should show the cumulative total. Important: this is a counter inside the application's memory, so **after a backend restart the line drops to 0** and starts again. The panel description says this.

**2. Average Response Time (ms)**

```promql
1000 * sum(rate(http_server_requests_seconds_sum{job="classbridge", uri!~"/health|/metrics"}[5m]))
     / (sum(rate(http_server_requests_seconds_count{job="classbridge", uri!~"/health|/metrics"}[5m])) > 0)
```

- Average = total time ÷ number of requests. Over the last 5 minutes: (seconds spent per second) ÷ (requests per second) = seconds per request.
- Example: in 5 minutes 300 requests took 30 s in total → 30 / 300 = 0.1 s = 100 ms.
- `1000 *` converts seconds to milliseconds (panel unit `ms`).
- `> 0` on the bottom part: if there were no requests, the bottom part is removed, so the result is "no data" instead of `NaN` or a wrong 0. No requests means there is no response time to show.

**3. HTTP Server Error Rate (%)**

```promql
(
  100 * (sum(rate(...{..., status=~"5.."}[5m])) or on() vector(0))
      / (sum(rate(...all application requests...[5m])) > 0)
)
and on() (up{job="classbridge"} == 1)
```

- Top: 5xx requests per second. `or on() vector(0)`: if no 5xx series exists yet, use 0 instead of "nothing". So with traffic and no errors, the panel correctly shows **0 %**.
- Bottom: all application requests per second, `> 0` removes it when there is no traffic (no division by zero; "no data" instead of a fake 0).
- `100 *`: share → percent (panel unit `percent`; red threshold line at 5 %, same as the alert).
- `and on() (up{job="classbridge"} == 1)`: keep the result only while the backend is up. When the backend is down, the panel shows "no data" instead of a misleading 0 % (rate over 5 minutes would otherwise still show old values for a while).

### HTTP 4xx vs 5xx

- **4xx = client error**: the request was wrong (401 not logged in, 403 not allowed, 404 not found, 400 bad input). The server works correctly when it answers this way.
- **5xx = server error**: the request was OK but the server failed (500 internal error, 503 unavailable). This is what operators must fix, so only 5xx is in the error rate and the alert.

### `docker-compose.yml` – new services

```yaml
prometheus:
  image: prom/prometheus:v3.16.0
  ports: ["127.0.0.1:9090:9090"]
  volumes:
    - ./deploy/prometheus/prometheus.yml:/etc/prometheus/prometheus.yml:ro
    - ./deploy/prometheus/alert-rules.yml:/etc/prometheus/alert-rules.yml:ro
    - prometheus-data:/prometheus
grafana:
  image: grafana/grafana:13.3.2
  depends_on: { prometheus: { condition: service_healthy } }
  ports: ["127.0.0.1:3000:3000"]
  environment:
    GF_SECURITY_ADMIN_USER: ${GRAFANA_ADMIN_USER:?...}
    GF_SECURITY_ADMIN_PASSWORD: ${GRAFANA_ADMIN_PASSWORD:?...}
    GF_AUTH_ANONYMOUS_ENABLED: "false"
    GF_USERS_ALLOW_SIGN_UP: "false"
  volumes:
    - grafana-data:/var/lib/grafana
    - ./deploy/grafana/provisioning:/etc/grafana/provisioning:ro
    - ./deploy/grafana/dashboards:/etc/grafana/dashboards:ro
```

- **Fixed versions.** `prom/prometheus:v3.16.0` is the latest stable Prometheus release on GitHub (5 Nov 2026), and the tag exists on Docker Hub. `grafana/grafana:13.3.2` is the latest stable Grafana GitHub release (24 Nov 2026). The Grafana Docker docs say `grafana/grafana` is the **Open Source** edition (the old `grafana/grafana-oss` repository is no longer updated; its newest tag is 13.0.2).
- **`127.0.0.1:` in `ports`.** The port is opened only on this computer's loopback address. Other devices in my network cannot open Prometheus or Grafana.
- **`:ro` (read-only) bind mounts.** The config files come from my project folder. The containers can read but not change them.
- **No `command:` for Prometheus.** The image's default command is already `--config.file=/etc/prometheus/prometheus.yml --storage.tsdb.path=/prometheus` (checked with `docker image inspect`), so the file is mounted exactly there.
- **Prometheus has no `depends_on: backend`.** Prometheus must keep running when the backend is down; otherwise it could not detect "backend down".
- **Grafana waits for a healthy Prometheus** (`condition: service_healthy`), so the datasource is reachable when Grafana starts.
- **Admin credentials from `.env`.** `GF_SECURITY_ADMIN_USER/PASSWORD` are Grafana settings given as environment variables. `:?` makes Compose stop with a message if they are missing. They only take effect on Grafana's **first** start (empty `grafana-data` volume); after that the password is stored in Grafana's own database.
- **`GF_AUTH_ANONYMOUS_ENABLED: "false"`**: nobody can view dashboards without logging in. `GF_USERS_ALLOW_SIGN_UP: "false"`: nobody can create a new account from the login page.
- **Healthchecks.** Neither image has `curl`. I checked: Prometheus has BusyBox `wget` (`/bin/wget`), Grafana (Alpine) has `/usr/bin/wget`. `wget -q -O /dev/null URL` downloads the page and throws it away; exit code 0 = healthy. `/-/healthy` is Prometheus' own health URL, `/api/health` is Grafana's.
- **`restart: unless-stopped`**: same as the other services.

### Persistence with named volumes

- `prometheus-data:/prometheus` – the stored metric history. Without it, all graphs would be empty after the Prometheus container is recreated. (Default retention: 15 days.)
- `grafana-data:/var/lib/grafana` – Grafana's own database (users, admin password, preferences).
- Datasource and dashboard are **not** in the volume; they are created again from the files at each start.
- `docker compose down` keeps the volumes; only `docker compose down -v` deletes them.

### `.env.example`

New lines: `GRAFANA_ADMIN_USER` and `GRAFANA_ADMIN_PASSWORD` with placeholders. The real values are only in `.env`, which Git ignores.

### Step c verification (automated, done with Claude Code)

| Check | Result |
|---|---|
| Metric names on running `/metrics` | `http_server_requests_seconds_count` / `_sum`, labels `status`, `uri` |
| `promtool check config prometheus.yml` | SUCCESS, 1 rule file found |
| `promtool check rules alert-rules.yml` | SUCCESS, 2 rules found |
| `promtool test rules alert-rules.test.yml` | SUCCESS (8 test groups) |
| Dashboard JSON | Valid JSON, strict UTF-8, no BOM; title correct; all queries use UID `classbridge-prometheus` |
| `docker compose config --quiet` without Grafana variables | Fails with "GRAFANA_ADMIN_USER is not set" (expected) |
| `docker compose config --quiet` with placeholder Grafana variables | Exit code 0 |
| `docker compose --dry-run up -d prometheus grafana` | Plans only the two new volumes and two new containers; postgres and backend untouched |
| Host ports 9090 and 3000 | Free before start |

### Step c verification (manual run with my real `.env`)

| Check | Result |
|---|---|
| `docker compose up -d prometheus grafana` | All four services `healthy`; existing `backend` and `postgres` containers were not recreated |
| Prometheus Targets | `classbridge` / `backend:8080/metrics` **UP** |
| Grafana | Admin login worked; Prometheus datasource and ClassBridge dashboard were provisioned automatically; title shows the correct name and student ID |
| Real traffic | 1 successful login, 61 authenticated `GET /api/auth/user`, 5 deliberately failed logins (HTTP 401) |
| HTTP Request Count panel | About 67 requests (= 1 + 61 + 5; `/health` and `/metrics` not counted) |
| Average Response Time panel | About 7.4 ms at the end of the demo |
| HTTP Server Error Rate panel | 0 % – the 401 responses were not counted as server errors |
| BackendDown | Stopped only the backend → target **DOWN** → alert **Inactive → Pending → Firing**. After `docker compose start backend` → target **UP**, alert **Inactive** |
| HighErrorRate | Checked only with the synthetic promtool tests; **not** triggered in the live application |
| Evidence | All planned Step c screenshots captured |

The 7.4 ms figure is a single local measurement with very light traffic on my own computer. It shows that the panel works, not how fast the application is in production.

## Step d – Centralized logging with Loki and Alloy (bonus tool)

### Basic ideas

**Centralized logging.** Every container writes its own log. Without a central system I have to run `docker logs` on each container and search by eye. Centralized logging collects the logs into one place, keeps them after the container is removed, and lets me search and filter them in a web UI (Grafana).

**Metrics vs logs.**

| | Metrics (step c) | Logs (step d) |
|---|---|---|
| What | Numbers over time (request count, response time) | Text lines describing single events ("Login failed: unknown username=…") |
| Answers | *How much? How often? Is it getting worse?* | *What exactly happened, and when?* |
| Collected | Prometheus pulls `/metrics` | Alloy reads container output and pushes it to Loki |
| Query language | PromQL | LogQL |

A metric tells me "5 logins failed"; the log tells me which username and at what time.

**Alloy, Loki and Grafana.**

| Tool | Job |
|---|---|
| **Alloy** | Collector. Finds the backend container, reads its log lines, parses them, adds labels and sends them to Loki. |
| **Loki** | Log database. Stores the lines and answers LogQL queries. Has no UI. |
| **Grafana** | UI. Asks Loki and shows the lines in **Explore**. |

Flow: `backend stdout → Docker → Alloy (via socket) → Loki (loki:3100) → Grafana Explore`.

**Why Alloy and not Promtail.** Promtail was Grafana's older log collector. Grafana Labs deprecated it (long-term support ended in 2026) and replaced it with Grafana Alloy, which can collect logs, metrics and traces with one tool. The plan also requires Alloy.

### Image versions

| Image | Why this tag |
|---|---|
| `grafana/loki:3.7.11` | Newest stable GitHub release (`releases/latest`, 27 Nov 2026); tag exists on Docker Hub. |
| `grafana/alloy:v1.22.0` | Newest stable GitHub release (`releases/latest`, 13 Nov 2026); tag exists on Docker Hub. |

Not `latest` and not `main-…` development tags (Loki's Docker Hub list is full of those).

### `deploy/loki/loki-config.yml`

This is a **local demonstration configuration**, not a production-ready, highly available logging cluster.

- `auth_enabled: false` – no tenant/login check. Acceptable only because Loki's port is **not published**; only Alloy and Grafana inside the Compose network can reach it.
- `http_listen_port: 3100` – the HTTP API: Alloy pushes to `/loki/api/v1/push`, Grafana queries, `/ready` shows readiness.
- **Single binary, single instance.** The image runs all Loki parts (receive, store, query) in one process. `instance_addr: 127.0.0.1` and `ring.kvstore.store: inmemory` mean "there is only me" – no Consul/etcd cluster store is needed.
- `replication_factor: 1` – keep one copy of each log line. In a real cluster Loki writes each line to 3 instances so one can fail. With one instance there is nowhere else to copy to.
- `path_prefix: /loki` and `chunks_directory` / `rules_directory` under `/loki` – **all** data is inside the `loki-data` named volume, so logs survive container recreation.
- `filesystem` storage – log data (chunks) is stored as files. No S3/GCS cloud object storage.
- **TSDB index** (`store: tsdb`, `schema: v13`). Loki stores the log text in compressed *chunks*, and a small *index* that says which chunks belong to which label set. TSDB is the recommended index type, v13 the current schema for Loki 3.x. `period: 24h` (one index file per day) is required for TSDB. `from: 2026-12-01` is the date this schema starts to apply.
- `analytics.reporting_enabled: false` – no usage statistics are sent to Grafana Labs (no external services).
- No retention is configured, so logs are kept until the volume is deleted. Fine for a short demo.

### `deploy/alloy/config.alloy`

An Alloy config is a chain of *components*. Each one has a name (e.g. `discovery.docker "backend"`) and passes its output to the next.

1. **`discovery.docker`** – asks the Docker API (`unix:///var/run/docker.sock`) for running containers. The `filter` block is sent to Docker, which returns only containers that have **both** labels `com.docker.compose.project=cb-esof401` and `com.docker.compose.service=backend`. Discovery is repeated every minute (default), so a recreated backend container (new ID) is found automatically.
2. **`discovery.relabel`** – copies the internal label `__meta_docker_container_label_com_docker_compose_service` (Docker label `com.docker.compose.service`, dots turned into `_`) into a normal label `service="backend"`. Labels starting with `__` are internal and never stored.
3. **`loki.source.docker`** – reads the logs of the discovered container through the Docker API (the same data as `docker logs`, stdout and stderr). It adds `job="classbridge"`. Its **read positions** are saved under `--storage.path`.
4. **`loki.process`** – `stage.json` reads the field `level` from the JSON line; `stage.labels` turns it into the label `level`. The log line itself is not changed, so `message`, `@timestamp`, `student_id` etc. stay visible. A non-JSON line (e.g. a startup banner) is **not** dropped; it is sent without a `level` label.
5. **`loki.write`** – sends the lines to `http://loki:3100/loki/api/v1/push`. If Loki is not ready yet, it retries.

**Compose project and service labels.** Docker Compose puts labels on every container it creates. I checked the running backend: `com.docker.compose.project = cb-esof401` and `com.docker.compose.service = backend`. These stay the same when the container is recreated, unlike the container ID. So filtering on them only matches *our* backend, not Postgres, Grafana, Prometheus, Loki, Alloy or other projects.

**Keep the project name `cb-esof401`.** `docker-compose.yml` now starts with the top-level property `name: cb-esof401`. Before, the name came from the folder (`CB-ESOF401` → `cb-esof401`), so a ZIP download (for example `CB-ESOF401-main`) would silently give Alloy no backend to collect. With the explicit name the project is `cb-esof401` under normal defaults, whatever the clone or ZIP folder is called. Explicit overrides still win: `docker compose -p <name>` and the `COMPOSE_PROJECT_NAME` environment variable change the project name, and then Alloy would find no backend because its filter requires exactly `cb-esof401`. The value matches the project that was already running, so container, network and volume names (`cb-esof401-<service>-1`, `cb-esof401_default`, `cb-esof401_<volume>`) stay the same.

**No Docker JSON wrapper stage.** With Docker's `json-file` log driver, log files on disk wrap each line as `{"log":"…","stream":"stdout","time":"…"}`. Alloy does not read those files; it uses the Docker API, which returns the original line. (The backend uses the `local` log driver, which the API also supports.) So the first stage can parse the application's JSON directly. An offline test confirmed this pipeline (see verification).

**Loki stream labels and high cardinality.** Loki groups lines into *streams*; one stream = one unique set of labels, e.g. `{job="classbridge", service="backend", level="WARN"}`. Loki indexes only labels, not the text. Every new label value creates a new stream. Our labels have very few values (`level`: INFO/WARN/ERROR), so there are only a few streams. Usernames, user IDs, request IDs, timestamps or messages would create thousands of tiny streams (*high cardinality*) and make Loki slow and big. Those stay inside the line and are searched with text filters or `| json`.

### Docker socket and security

`/var/run/docker.sock` is the door to the Docker daemon. Alloy needs it to list containers and read their logs.

- **`:ro` is not a read-only API.** `:ro` only stops writing to the socket *file*. Through the socket a program can still call **every** Docker API action: start containers, read other containers' environment variables (secrets), mount the host disk. Access to the socket is close to root access on the Docker host.
- **The discovery filter is not a security boundary.** It only decides which logs are *collected*. Alloy still technically could call other API endpoints.
- **What I did to reduce the risk:**
  - Alloy runs as the image's non-root user `alloy` (UID 473) instead of the default `root`.
  - On Docker Desktop the socket inside containers is `root:root`, mode `660` (checked with `stat`). `group_add: ["0"]` gives the `alloy` user only the group needed to open the socket. A test with a non-root curl container showed: without the group → refused; with `--group-add 0` → `/_ping` returned `OK` (HTTP 200).
  - `no-new-privileges:true` – the process cannot gain more rights later (e.g. via setuid programs).
  - Not `privileged`, no Docker TCP port 2375, no Docker Desktop setting changed.
  - The Alloy UI is published only on `127.0.0.1:12345`.
- On a real Linux server the socket group is usually `docker` with a different GID; the `group_add` value would have to match that GID.

### `docker-compose.yml` – new services

**loki**

- `command: ["-config.file=/etc/loki/loki-config.yml"]` – use my config instead of the image's built-in one.
- Config mounted `:ro`; `loki-data:/loki` – persistent storage. In the image `/loki` belongs to UID 10001 (the user Loki runs as), and Docker copies this owner into the empty named volume, so Loki can write there.
- **No `ports:`** – only reachable inside the Compose network.
- **No healthcheck.** The Loki 3.7.11 image is *distroless*: it contains only `/usr/bin/loki`, no shell, `wget` or `curl`, and Loki has no health sub-command. A healthcheck command cannot be run inside it. Readiness is checked manually with `GET http://loki:3100/ready` from the Grafana container (which has `wget`).

**alloy**

- `command: run … --storage.path=/var/lib/alloy/data` – the folder for Alloy's state and Docker read positions; the `alloy-data` volume is mounted there, so positions survive a restart and Alloy resumes reading near where it stopped. This reduces duplicate or missed lines, but it does **not** guarantee exactly-once delivery (e.g. lines read but not yet pushed when Alloy stops may be sent again or lost).
- `--server.http.listen-addr=0.0.0.0:12345` – Alloy's UI/API listens on all container interfaces (default is only the container's own `127.0.0.1`, which a published port cannot reach). Published only to the host's `127.0.0.1`.
- `depends_on: loki: condition: service_started` – Alloy starts after Loki. `service_healthy` is not possible because Loki has no healthcheck; `loki.write` retries failed pushes, so Alloy can start before Loki is ready.
- **Healthcheck.** The Alloy image (Ubuntu 24.04) has no `curl`/`wget`, but has `bash`. Bash can open a TCP connection with `/dev/tcp/HOST/PORT`. The command sends `GET /-/ready` and checks that the first answer line contains ` 200 `. Tested: exit 0 while Alloy runs, exit 1 when it does not.
- `restart: unless-stopped` on both, as for the other services.

### `deploy/grafana/provisioning/datasources/loki.yml`

- `name: Loki`, `type: loki`, `uid: classbridge-loki` (fixed ID).
- `url: http://loki:3100`, `access: proxy` – the Grafana server talks to Loki; my browser never needs to reach Loki.
- `isDefault: false` – Prometheus stays the default; the existing Prometheus datasource and dashboard are unchanged.
- The provisioning folder is a bind mount, so the new file is already visible inside the running Grafana. It is loaded with the admin API `POST /api/admin/provisioning/datasources/reload` – no restart, and the `grafana-data` volume is not touched.

### Basic LogQL

```logql
{job="classbridge"}                                  # all ClassBridge logs (stream selector)
{job="classbridge"} |= "Login failed"                # line contains this text
{job="classbridge", level="WARN"}                    # label filter: only WARN lines
{job="classbridge", level="WARN"} | json | student_id="20222022425"   # parse JSON, filter on a field
```

- `{…}` selects streams by label (fast, uses the index).
- `|=` keeps lines that contain the text; `!=` removes them.
- `| json` turns the JSON fields into temporary labels at query time (not stored, so no cardinality problem).

### Step d verification (automated, done with Claude Code)

| Check | Result |
|---|---|
| Docker context / engine | `desktop-linux`, engine 29.10.1, linux/amd64 |
| Backend Compose labels | `com.docker.compose.project=cb-esof401`, `com.docker.compose.service=backend` |
| Socket in container | `root:root`, mode `srw-rw----` |
| Socket API (temporary curl container, read-only calls) | Non-root without group: refused. Non-root with `--group-add 0`: `/_ping` → `OK` (200), `/version` → 29.10.1, API 1.57 |
| `loki -verify-config` | `config is valid`, exit 0 |
| `alloy validate` | exit 0 |
| Offline pipeline test (`loki.source.file` → same `loki.process` → `loki.echo`) | JSON WARN/INFO lines got `level` label, full JSON kept; non-JSON line passed through without `level` |
| Alloy healthcheck command in the image as user `alloy` | exit 0 when running (`HTTP/1.0 200 OK`), exit 1 when not |
| `docker compose config --quiet` | exit 0 |
| Existing services | Config hashes of postgres, backend, prometheus, grafana equal the running containers → not recreated |
| `docker compose --dry-run up -d loki alloy` | Creates only `loki-data`, `alloy-data`, `loki`, `alloy` |
| Secret scan of new files | No passwords/tokens |

These automated checks validate the **configuration only**. The runtime behaviour was confirmed manually by me (next table).

### Step d verification (manual run, confirmed by me)

| Check | Result |
|---|---|
| `docker compose up -d loki alloy` | Started Loki and Alloy; the existing four services were not recreated |
| `docker compose ps` | All six services running |
| Loki readiness (`docker compose exec grafana wget -qO- http://loki:3100/ready`) | `ready` |
| Alloy UI (http://localhost:12345) | All components healthy |
| Docker socket on Windows Docker Desktop | Worked for the non-root `alloy` user |
| `discovery.docker.backend` | Discovered the backend container (project `cb-esof401`, service `backend`) |
| Grafana datasource reload API | Loki datasource loaded **without** restarting Grafana |
| Default datasource | Prometheus is still the default |
| Fresh WARN logs | 3 failed logins with fictional credentials |
| Grafana Explore `{job="classbridge"}` | Real backend JSON logs shown from Loki |
| `{job="classbridge"} \|= "Login failed"` | Found the failed-login lines |
| `{job="classbridge", level="WARN"}` | Label filter worked |
| `student_id` | Visible in the original JSON log line |
| Loki label values | `service` → `backend`, `job` → `classbridge` (no other containers collected) |
| Evidence | Screenshots 20–28 captured |

INFO and WARN logs were verified live in Loki. No live ERROR-level Loki demonstration was performed; no failure was caused on purpose. ERROR logging is verified only by an isolated automated test (see the ERROR logging section).

### Step d limitations (still valid)

- The socket is mounted `:ro`, but this does **not** make the Docker API read-only; socket access is close to root on the Docker host.
- The discovery filter limits what is collected; it is **not** a security boundary.
- Loki is a single-instance local educational deployment, not a highly available cluster.
- Loki has no Docker healthcheck (distroless image without shell, `wget` or `curl`); readiness is checked manually through the Grafana container.
- Alloy's saved positions help it resume reading, but do not guarantee exactly-once delivery.
- The Alloy filter needs the Compose project name `cb-esof401`. `docker-compose.yml` now sets `name: cb-esof401` explicitly (see above).

## Step e – GitHub Actions CI and GHCR publishing

File: `.github/workflows/ci.yml`. **Status: configured, checked locally, and then verified on GitHub (see "GitHub runtime verification" below).**

### Basic ideas

- **Continuous integration (CI):** every push or pull request automatically compiles the code and runs all tests on a clean machine. Broken code is found early.
- **Continuous delivery:** after CI passes, a ready-to-run artifact (here a Docker image) is built and stored automatically. A human still decides when it goes live.
- **Continuous deployment:** the new version is also started on a live server automatically. **This project does NOT do that**; it has no live server, so the pipeline stops at delivery of the image to GHCR.
- **Workflow:** one YAML file in `.github/workflows/`. **Trigger** (`on:`) = what starts it. **Job** = a group of steps on one **runner** (a fresh GitHub-hosted Ubuntu VM). **Step** = one action (`uses:`) or one shell command (`run:`). Jobs run in parallel unless `needs:` orders them.

### Triggers

| Trigger | Meaning |
|---|---|
| `push` to `esof401-deploy`, `main` | run on every push to these branches |
| `pull_request` to `main` | run for PRs. I use the ordinary event, not `pull_request_target`, because the latter runs with repository secrets and write rights on code from a fork. |
| `workflow_dispatch` | manual "Run workflow" button |

### The three jobs

`build-and-test` → `docker-package` → `publish-ghcr`. `needs:` makes each job start only if the previous one succeeded. A failed test turns job 1 red, and jobs 2 and 3 are skipped.

1. **Build and Test**
   - `services: postgres` starts a temporary `postgres:17` container next to the job. It is deleted when the job ends. `options: --health-cmd "pg_isready ..."` makes the job wait until the database accepts connections. The job runs directly on the runner (not in a container), so the database is reached at `localhost:5432` via `ports: 5432:5432`.
   - `actions/setup-java` with `distribution: temurin`, `java-version: '17'` installs Java 17 (same as the project). `cache: maven` stores `~/.m2` between runs, keyed by a hash of `pom.xml`, so dependencies are not downloaded every time (**dependency caching**).
   - `chmod +x mvnw`: Git stores `backend/mvnw` as mode `100644` (not executable), so Linux would answer "Permission denied". (`.gitattributes` already forces LF line endings for `mvnw`, so CRLF is not a problem.)
   - `./mvnw --batch-mode clean verify`: the **Maven Wrapper** downloads the exact Maven version from `maven-wrapper.properties`, so CI needs no separate Maven install. `clean` deletes old output, `verify` compiles and runs all tests. `--batch-mode` gives plain logs without progress bars. If compilation or any test fails, Maven returns a non-zero exit code and the step and the job fail. Nothing is skipped (no `-DskipTests`).
   - Flyway runs by itself when the Spring Boot test context starts, using `DB_URL`, so the migrations are tested against the empty CI database too.
   - `actions/upload-artifact` with `if: always()` stores `target/surefire-reports/` even when tests failed. The reports only contain output of tests that use the public CI values.
2. **Docker Package:** `docker build backend` with the existing multi-stage `backend/Dockerfile` (the build stage skips tests because job 1 already ran them). Nothing is pushed. No secrets and no `--build-arg` are used.
3. **Publish to GHCR:** only runs when `github.event_name == 'push' && github.ref == 'refs/heads/main'`. It builds the same Dockerfile with the same context and pushes it.

**Why the image is built twice on `main`:** job 2 cannot publish, because permissions are set per job, and job 2 must not have `packages: write` (it also runs for pull requests). The simplest safe alternative would be passing the image between jobs as a tar artifact, which needs more lines. I chose two plain builds; the cost is about one extra minute on `main` pushes.

### Environment variables the tests need

Found by reading the code, not guessed:

| Variable | Read in | Value in CI |
|---|---|---|
| `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` | `application.properties` | local CI Postgres |
| `JWT_SECRET` | `SecurityConfig` – must be valid Base64 and decode to ≥ 32 bytes | Base64 of a public 47-character test string |
| `CLASSBRIDGE_ATTACHMENT_STORAGE_DIR` | `AttachmentStorageService` (creates the folder) | `${{ runner.temp }}/attachments` |
| `BOOTSTRAP_SUPERADMIN_*` | `SuperadminBootstrap` | not set; it then skips creation and no test needs it |

`STUDENT_ID` is not needed (logback falls back to `unknown`). Only two test classes load the Spring context (`ClassBridgeApiApplicationTests`, `ObservabilityEndpointsTests`); they need the database and `JWT_SECRET`. The other test classes are plain unit tests.

### Public CI values vs real secrets

The CI database exists for a few minutes on a throw-away VM and holds no real data. Its password and the test `JWT_SECRET` are written in the public workflow file on purpose. They protect nothing, so they are not secrets. My real `.env` values (real database password, real `JWT_SECRET`) are never put in the workflow, never added to GitHub, and never needed by CI, because CI does not deploy anywhere. If a real secret were needed, it would go into GitHub *Secrets*, never into the YAML.

### Permissions, token and pinning

- `permissions: contents: read` at the top: every job can only read the repository. This is **least privilege**.
- Only `publish-ghcr` adds `packages: write`. The build and test job has no write rights, so a malicious dependency or test could not push images.
- `secrets.GITHUB_TOKEN` is created automatically for each run and expires when the run ends. No Personal Access Token is created or stored. It is passed only to `docker login` through `--password-stdin`, so it is not visible in the command line.
- `persist-credentials: false` in `actions/checkout`: the token is not left in `.git/config` for later steps.
- **SHA pinning:** `uses: actions/checkout@3d3c42e5…  # v7.0.1`. A tag such as `v7` can be moved by whoever controls the action repository; a full commit SHA cannot. The comment says which release the SHA belongs to. I checked each SHA against the tag in the official `actions/*` repositories (see below).

| Action | Release | Commit SHA |
|---|---|---|
| `actions/checkout` | v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| `actions/setup-java` | v6.3.0 | `d1374f8ac74474200d16ef8ecee22c7ae7a51880` |
| `actions/upload-artifact` | v7.0.2 | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |

Sources: the latest-release records at `api.github.com/repos/actions/<name>/releases/latest` and `git ls-remote` of the tag in `github.com/actions/<name>`; both gave the same SHA. I used the plain `docker` command instead of `docker/*` actions, so there are fewer third-party actions to trust.

### GHCR and tags

GHCR (`ghcr.io`) is GitHub's container registry. Image: `ghcr.io/faruk5634/cb-esof401` (`${GITHUB_REPOSITORY,,}` makes it lowercase, which GHCR requires). Two tags are pushed:

- `latest`: moves to the newest `main` build.
- `<full commit SHA>`: never changes, so one exact build can be found and started again.

The label `org.opencontainers.image.source` links the package to the repository on GitHub. A new package is private by default, even for a public repository. Visibility is not changed automatically; I checked it by hand in the package settings (it was Public).

### Why publishing is limited to `main` pushes

Pull requests and feature branches may contain unreviewed code, and `latest` should always mean "reviewed and merged". Manual runs (`workflow_dispatch`) are excluded so nobody publishes an arbitrary branch by accident.

### Step e checks done locally

- YAML parsed (SnakeYAML from the local Maven cache): triggers, `permissions`, `needs` and the `if:` condition are as described above.
- All three action SHAs compared against the official repositories.
- Searched the workflow: no `pull_request_target`, no `.env`, the only secret reference is `secrets.GITHUB_TOKEN`.
- NOT done locally in Step e: `actionlint`, a fresh local Maven test run and a fresh local Docker build (Docker Desktop was not running). The Maven tests were run in Step a and the Docker build in Step b; the Step e results come from GitHub, below.

### Not yet verified

- Cache behaviour: the Maven cache was configured, but I did not record whether it was a cache hit or miss.
- Anonymous pulling was not tested independently (I was possibly logged in to Docker).
- The root cause of the first GHCR failure (see below).

### GitHub runtime verification (done by me on GitHub)

Repository: `Faruk5634/CB-ESOF401` (public). This is separate from the local checks above.

| Event | Result |
|---|---|
| First push to `esof401-deploy` | ClassBridge CI started. Build and Test passed on the Linux runner: **24 tests, 0 failures, 0 errors, 0 skipped**; Maven total time 33.841 s; the Spring Boot JAR was packaged. Docker Package built `classbridge-api:ci`. Surefire reports were uploaded as an artifact. Publish to GHCR was **skipped**, as designed. |
| Pull request `esof401-deploy` → `main` | CI passed; Publish to GHCR skipped. |
| Merge (merge commit) | The workflow on `main` ran all three jobs. |
| First `main` run | Publish to GHCR **failed** (see below). |
| Re-run of failed jobs | Publish to GHCR **succeeded**. |

The test count in the workflow is not hardcoded; 24 is what Maven reported.

### First GHCR publish failed, re-run succeeded

Observed facts:

- Build and Test and Docker Package succeeded.
- `docker login` printed `Login Succeeded`, and all ten layers were reported `Pushed`.
- The registry then answered `error from registry: denied` and the step exited with code 1.
- The package already existed. Package settings (Manage Actions access) listed `CB-ESOF401` with the Admin role. The run's `GITHUB_TOKEN` permissions were `Contents: read`, `Metadata: read`, `Packages: write`.

I used **Re-run failed jobs**, and the second attempt succeeded. I changed no workflow configuration, expanded no permissions and created no Personal Access Token.

**Root cause: not confirmed.** A temporary registry-side problem is possible, but I did not prove it. Because a re-run fixed it with identical configuration, I could not find a configuration error in the workflow.

A separate, non-fatal message appeared at login: Docker warned that the credential is stored unencrypted in a Docker config file on the runner. The runner is a throw-away VM, so this did not fail the job. The token is short-lived and the VM is deleted after the run.

### GHCR package verification

- Image `ghcr.io/faruk5634/cb-esof401`: both tags are present, `latest` and the full commit SHA.
- Package visibility is **Public** (checked in the package settings by me; it was not changed by the workflow).
- I pulled the image with Docker Desktop. Digest: `sha256:46bd4963c61e9e24e926c86798e138425875daae789b07f925c92033c98cc035`. The image appeared in the local image list.
- I confirmed the OCI `source` and `revision` labels.
- I did not start the pulled image; the existing Compose backend keeps running unchanged.

### Cleaning the private assignment files out of the published history

The `assignment/` folder (private course files) was committed in the first development commit. Before publishing I removed it from the history that would be pushed, without changing the work:

1. Backed up the private files and a full Git bundle outside the repository, and verified them (bundle verification, file hashes).
2. Created an isolated Git worktree from the original `origin/main` base.
3. Recreated the first development commit without `assignment/`, keeping its author, date and message.
4. Cherry-picked the five other development commits unchanged.
5. Added `/assignment/` to `.gitignore` and changed the `CLAUDE.md` rule to say the folder is private, optional and must never be committed (one extra commit).
6. Verified that no `assignment/` path and none of the private file contents exist anywhere in the history of the branch to publish, and that the tree differed from the original only by the removed files plus those two edits.
7. Switched the working folder to the clean branch (keeping the same name `esof401-deploy`), restored the private files locally and verified them; verified the `.env` integrity.
8. Pushed only the clean development branch; the old history stays in a local recovery branch that is never pushed.

The commit SHAs of the published commits therefore differ from the ones in my earlier local notes.

### Evidence screenshots (29–41)

29 public repository · 30 feature-branch CI success · 31 Maven test results · 32 Docker packaging · 33 Surefire artifact · 34 pull request · 35 pull-request CI success · 36 merged pull request · 37 first GHCR publishing failure · 38 successful `main` pipeline · 39 successful GHCR publishing logs · 40 GHCR package and image tags · 41 successful image pull and OCI label verification.

Total evidence so far: 41 screenshots.


## Step f – Traffic generator (`scripts/`)

Status: **implemented, statically checked, mock-tested and verified live (see "Runtime verification" below).**

### Why a traffic generator?
Prometheus and Grafana only show data when requests reach the backend. The scripts send a small, steady, sequential stream of real requests so the dashboard panels, the INFO/WARN logs and the Loki searches have something to show.

### What the application offers (read from the source)
| Item | Fact |
|---|---|
| Login | `POST /api/auth/login`, body `{"username","password"}` (both `@NotBlank`) |
| Login answer | 200 `{"accessToken","tokenType":"Bearer","expiresIn":900}`; wrong user, wrong password or inactive account → empty **401** |
| Profile | `GET /api/auth/user` – any authenticated role |
| Read-only demo endpoint | `GET /api/superadmin/schools` – role `SUPERADMIN` only |
| Announcements | `GET /api/announcements` – only `SCHOOL_ADMIN`, `SCHOOL_VICE_ADMIN`, `TEACHER`, and the account must belong to a school. **Superadmin gets 403**, so the scripts do not use it. |
| First-login rule | If the JWT has `must_change_password=true`, every `/api/` call except `GET /api/auth/user` and `POST /api/auth/change-password` returns **403** |
| Password change | `POST /api/auth/change-password`, `{"currentPassword","newPassword"}` (8–20 chars). It raises `credential_version`, so **old tokens stop working (401)** |
| Rate limiting | None on login (only on password recovery). Failed logins are only logged (WARN). |

The bootstrap Superadmin is created without `must_change_password`, so it can use the endpoints above directly. **No school, user or announcement is created by the scripts.** An empty schools list (`[]`) is still a normal 200 answer.

### How the scripts work
1. `GET /health` must return 200, otherwise the script stops.
2. For each round (default 6): log in (200, INFO log), read the JWT from the `accessToken` field, call `GET /api/auth/user` and `GET /api/superadmin/schools` with `Authorization: Bearer <jwt>`, and in the first 3 rounds send one login for a **fictional** user (`traffic-demo-nobody`) that must answer **401** (WARN log).
3. Wait `DelaySeconds` (default 20 s) between rounds (not after the last one). Prometheus scrapes every 15 s. Six rounds have five delays, so the run takes 100 s plus request time (a bit under 2 minutes), which spans several scrapes and gives the 5-minute `rate()` panels real values.
4. Print a summary and exit.

The Grafana panels exclude `/health` and `/metrics`, so the health check does not count. Login, profile and schools requests do.

### 4xx versus 5xx
A 401 means "the client is not authenticated" – the server worked correctly. Only **5xx** responses count in the *HTTP Server Error Rate* panel and the `HighErrorRate` alert. The scripts never send anything that should cause a 5xx, so **they do not demonstrate that alert or an ERROR log**.

### Secure credential handling
- No username, password or token is stored in the scripts. Use an existing account (e.g. the bootstrap Superadmin from your private `.env`) – the scripts never read `.env`.
- Either set `CB_TRAFFIC_USERNAME` / `CB_TRAFFIC_PASSWORD` in the current terminal only, or type them when asked (PowerShell: `Read-Host -AsSecureString`; Bash: `read -s`).
- The Bash script sends the JSON body and the Authorization header to `curl` through stdin (`-d @-`, `-H @-`), so they do not appear in the process list. No `set -x`, no verbose curl, no response bodies printed.
- TLS verification is not disabled (the default is plain `http://localhost`).

### Exit codes
`0` = no unexpected errors. `1` = health check, login or any request answered unexpectedly (e.g. connection error, wrong status, missing `accessToken`). `2` = missing/invalid input. Failed authentication stops the run immediately.

### Running
Windows PowerShell 5.1+ (no extra tools):
```powershell
.\scripts\generate-traffic.ps1
.\scripts\generate-traffic.ps1 -BaseUrl http://localhost:8080 -Rounds 10 -DelaySeconds 30
```
Bash (Linux/macOS/Git Bash; needs `bash`, `curl`, `sed`, `tr`; no `jq`):
```bash
bash scripts/generate-traffic.sh
bash scripts/generate-traffic.sh http://localhost:8080 10 30 5   # URL rounds delay failed-logins
```
`.gitattributes` forces LF line endings for `*.sh`, otherwise Git on Windows could convert them to CRLF and Bash would fail.

### Expected output (shape)
```
Health check OK
Round 1/6
  login            -> 200 OK
  GET /api/auth/user         -> 200 OK
  GET /api/superadmin/schools -> 200 OK
  failed login (fictional user) -> 401 expected
...
---- Summary ----
Successful requests      : 19
Expected negative (401)  : 3
Unexpected errors        : 0
```
(1 health check + 6 rounds × 3 successful calls = 19 successful, plus 3 expected 401s, with the defaults.)

### Runtime verification (done by the student)

**Validation levels.** *Static:* PowerShell parser and `bash -n`, invalid-argument checks, JSON helper tests. *Mock:* the PowerShell script with `Send-Request` replaced by a fake function (success and mocked HTTP 500), no HTTP sent. *Live:* the runs below against the Docker Compose stack with the existing SUPERADMIN account. No users, schools or announcements were created.

**PowerShell (live, default parameters: 6 rounds, 20 s delay, 3 failed logins).** Health check HTTP 200 (application UP); 6 logins 200; 6 profile requests 200; 6 schools list requests 200; 3 deliberate failed logins 401. Summary: 19 successful, 3 expected negative, 0 unexpected errors (22 requests in total). The summary exception from the variable collision (see `lessons-learned.md`) no longer occurs. The final PowerShell process exit code was not independently captured.

**Bash (live, Git Bash on Windows).** Short test `bash scripts/generate-traffic.sh http://localhost:8080 1 0 1`: 4 successful, 1 expected negative, 0 unexpected errors, exit code 0. The default full run then gave 19 / 3 / 0 and exit code 0. Native Linux and macOS were **not** tested.

**Grafana (screenshot 43).** All three panels were checked on the dashboard titled with the student name and ID:
- *HTTP Request Count* reached about 59. It is cumulative, so it includes earlier test runs and not only the last script execution.
- *Average Response Time* was about 39 ms near the end of the interval. This is one observation from the local environment, not a performance benchmark.
- *HTTP Server Error Rate* was 0 % during the observed traffic. HTTP 401 answers are client errors (4xx); only 5xx responses raise this rate, so the deliberate failed logins do not.

**Loki (screenshots 44–46).** Three queries were run. Each is a separate rolling 15-minute window that also contains earlier test runs, so the counts cannot be attributed to a single script execution.

| Query | Result |
|---|---|
| `{job="classbridge", service="backend", level="INFO"} \|= "Login succeeded"` | 15 INFO logs |
| `{job="classbridge", service="backend", level="WARN"} \|= "Login failed"` | 7 WARN logs; they show the fictional username `traffic-demo-nobody` |
| `{job="classbridge", service="backend"} \| json \| student_id="20222022425"` | 20 logs (13 INFO, 7 WARN); JSON fields `timestamp`, `level`, `message`, `student_id` |

**Not demonstrated live:** the scripts send no HTTP 500 and cause no ERROR log, so there was **no** live 5xx, live ERROR log or `HighErrorRate` alert demonstration. ERROR logging itself is covered by an isolated automated test (see the ERROR logging section).

**Remaining limitations:** no native Linux/macOS run; PowerShell exit code not captured; response time is not a benchmark.

### Step f evidence screenshots (42–47)
42 PowerShell traffic generator summary · 43 Grafana dashboard with all three panels, including the server error rate (one screenshot) · 44 Loki successful login INFO logs · 45 Loki failed login WARN logs · 46 Loki JSON `student_id` filtering · 47 Bash traffic generator successful execution.

Total evidence so far: 47 screenshots.

### Step f – final parameters and safety rules
- **Parameters (both scripts):** base URL (default `http://localhost:8080`), rounds 1–100 (default 6), delay 0–300 s (default 20), failed logins 0–10 (default 3). Bash takes them as four optional positional arguments in that order, accepts at most 3 digits per number (no overflow) and rejects non-numbers, out-of-range values and extra arguments (exit 2). Use `bash scripts/generate-traffic.sh` – this works without `chmod +x`.
- **Plain HTTP:** `http://` is allowed only for `localhost`, `127.0.0.1` and `[::1]`. Any other host must use `https://` so credentials are never sent unencrypted to a remote machine. Otherwise the script exits with 2.
- **curl errors (Bash):** the curl exit code is checked as well as the HTTP status. If curl fails (timeout, incomplete transfer), the request counts as status `000`, an unexpected error, even if a 200 header arrived.
- **JSON handling (Bash):** `\` and `"` in the username/password are escaped. Control characters (tab, newline…) are rejected without printing the value. The token is read with `sed`, tolerating spaces around the `:`.
- **Temporary data:** the Bash response file is created private (`umask 077`, `chmod 600`), emptied right after the JWT is read, and deleted on exit. PowerShell sets the login response to `$null` after reading the token. Passwords and JWTs never appear in command-line arguments (Bash passes them to curl through stdin).
