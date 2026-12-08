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
