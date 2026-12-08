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
