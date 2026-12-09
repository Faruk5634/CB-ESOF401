# ClassBridge – Deploy and Observe (ESOF401 Final Assignment)

| | |
|---|---|
| Student | Ömer Faruk Ölünk (20222022425), Software Engineering |
| Course | ESOF401 – Software Deployment and Maintenance, final assignment "From Code to Production: Package, Deploy and Observe a Small Application" |
| Repository | <https://github.com/Faruk5634/CB-ESOF401> |

This repository is a **separate copy** of my existing ClassBridge application. It was made only for this assignment and is independent of the original ClassBridge repository (which was not changed).

- **Reused application (not the assignment work):** ClassBridge, a multi-tenant school communication and administration prototype (Spring Boot backend, React frontend). See [Original ClassBridge application](#original-classbridge-application).
- **Work done for this assignment (deployment and observability only):** Docker packaging, Docker Compose, Prometheus + Grafana monitoring, centralized logging with Loki + Alloy (optional bonus tool), GitHub Actions CI with GHCR publishing, traffic generators and documentation. The only application changes are the ones needed to make it observable: Actuator `/health` and `/metrics`, JSON logging with `student_id`, log lines in `AuthController` (INFO on successful login, WARN on failed login) and tests for the two endpoints. No business logic was changed and no feature was removed.

## Tools used

| Phase | Tool | Role here |
|---|---|---|
| Packaging | Docker (Engine + Compose) | Backend image and the six-service stack |
| Deployment (CI/CD) | GitHub Actions | Build, test, package, conditional publish to GHCR |
| Monitoring | Prometheus + Grafana | Metrics, alert rules, dashboard |
| Logging (optional bonus) | Grafana Loki + Grafana Alloy | Central JSON logs, search and level filter in Grafana |

## Technology stack (as configured in this repository)

| Component | Version / image | Source |
|---|---|---|
| Java | 17 | `backend/pom.xml` |
| Spring Boot | 4.1.1 | `backend/pom.xml` |
| logstash-logback-encoder | 8.1 | `backend/pom.xml` |
| Build image | `maven:3.10.0-eclipse-temurin-17` | `backend/Dockerfile` |
| Runtime image | `eclipse-temurin:17.0.21.1_2-jre` | `backend/Dockerfile` |
| PostgreSQL | `postgres:17` | `docker-compose.yml` |
| Prometheus | `prom/prometheus:v3.16.0` | `docker-compose.yml` |
| Grafana (OSS) | `grafana/grafana:13.3.2` | `docker-compose.yml` |
| Loki | `grafana/loki:3.7.11` | `docker-compose.yml` |
| Alloy | `grafana/alloy:v1.22.0` | `docker-compose.yml` |
| Frontend (not in Compose) | React ^19.2.8, TypeScript ~6.0.2, Vite ^8.3.0 | `frontend/package.json` |

Flyway (schema migrations), Spring Security with JWT and the Maven wrapper are also used by the backend.

## Architecture overview

Six Compose services run in one Compose project named `cb-esof401`:

```text
client / traffic scripts --HTTP--> backend :8080 --JDBC--> postgres :5432
Prometheus  --pulls /metrics every 15 s-->  backend
Grafana     --queries-->  Prometheus (metrics)  and  Loki (logs)
Alloy       --reads backend container logs through the Docker socket--> pushes them to Loki
```

Diagrams (runtime architecture and CI/CD workflow) with plain-English explanations: [docs/esof401/architecture.md](docs/esof401/architecture.md).

## Prerequisites

- Docker Desktop (Compose v2, i.e. the `docker compose` command) running.
- Git.
- PowerShell 5.1+ on Windows, or Git Bash / a Linux or macOS shell (for the Bash traffic generator: `bash`, `curl`, `sed`, `tr`).
- Free host ports 8080, 9090, 3000 and 12345.
- You do **not** need Java or Maven on the host to run the stack: the image is built inside Docker. (You do need them to run the backend tests locally.)

## Quick start (fresh clone)

```powershell
git clone https://github.com/Faruk5634/CB-ESOF401.git
cd CB-ESOF401
git checkout main
Copy-Item .env.example .env
```

> The Compose project name is fixed to `cb-esof401` by `name:` in `docker-compose.yml`, so the folder name (clone or ZIP download) does not matter under normal defaults. Alloy's log discovery filter requires exactly this name. An explicit `-p` option or a `COMPOSE_PROJECT_NAME` variable would override it and Alloy would collect no logs, so do not use them with another name.

### Secure `.env` setup

Edit `.env` (it is ignored by Git; never commit it, never paste its content into issues or screenshots). Replace every placeholder from `.env.example`:

| Variable | Meaning |
|---|---|
| `DB_USERNAME`, `DB_PASSWORD` | PostgreSQL user and password; Docker creates the database with them on first start |
| `JWT_SECRET` | Base64-encoded random key that decodes to at least 32 bytes (the backend refuses to start otherwise) |
| `STUDENT_ID` | Added as `student_id` to every JSON log line |
| `BOOTSTRAP_SUPERADMIN_USERNAME`, `BOOTSTRAP_SUPERADMIN_PASSWORD` | Optional, see [Superadmin bootstrap](#superadmin-bootstrap) |
| `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` | Grafana login; applied only on Grafana's first start (changing them later needs a password reset inside Grafana) |

Generate a `JWT_SECRET` in PowerShell (the value is shown once so you can paste it into `.env`; do not commit it):

```powershell
$b = New-Object byte[] 48
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($b); $rng.Dispose()
[Convert]::ToBase64String($b)
```

Every `docker compose` command, even `docker compose ps`, stops with an error such as `JWT_SECRET is not set` until all required variables exist in `.env`.

### Build and start

```powershell
docker compose config --quiet      # checks the file and .env; prints nothing when valid
docker compose up -d --build       # builds the backend image locally and starts all six services
docker compose ps                  # wait until the services show "healthy"
```

The first build downloads Maven dependencies and can take several minutes. The backend has a 90 s start period (Spring Boot + Flyway migrations), so it may show `health: starting` for a while.

> **The backend is always built locally.** `docker-compose.yml` uses `build: ./backend` (image `classbridge-backend:local`). Pulling the image from GHCR does **not** replace the backend container of the Compose stack.

### Verify

```powershell
curl.exe -s http://localhost:8080/health                      # {"groups":["liveness","readiness"],"status":"UP"}
curl.exe -s http://localhost:8080/metrics | Select-String "http_server_requests_seconds_count" | Select-Object -First 3
curl.exe -s http://localhost:9090/-/healthy                   # Prometheus
curl.exe -s http://localhost:3000/api/health                  # Grafana
docker compose exec grafana wget -qO- http://loki:3100/ready # Loki (should print "ready")
docker compose logs --tail 30 backend                         # JSON log lines with student_id
```

The important result of the health check is `"status":"UP"`; the `groups` field may list additional details.

Five services have configured healthchecks (`postgres`, `backend`, `prometheus`, `grafana`, `alloy`) and show `healthy` in `docker compose ps`. `loki` has none (its image contains no shell, `wget` or `curl`), so its readiness is checked separately through the Grafana container, as in the command above.

## Services and ports

| Service | Image | Host port binding | Internal port | Reachable from |
|---|---|---|---|---|
| `backend` | built from `./backend` | `8080:8080` (**all interfaces**) | 8080 | host and network |
| `postgres` | `postgres:17` | none | 5432 | Compose network (no published host port) |
| `prometheus` | `prom/prometheus:v3.16.0` | `127.0.0.1:9090:9090` | 9090 | this computer only |
| `grafana` | `grafana/grafana:13.3.2` | `127.0.0.1:3000:3000` | 3000 | this computer only |
| `loki` | `grafana/loki:3.7.11` | none | 3100 | Compose network (no published host port); used by Alloy and Grafana |
| `alloy` | `grafana/alloy:v1.22.0` | `127.0.0.1:12345:12345` (Alloy UI) | 12345 | this computer only |

Named volumes: `postgres-data`, `attachments` (backend), `prometheus-data`, `grafana-data`, `loki-data`, `alloy-data`.

## Superadmin bootstrap

This is existing ClassBridge behavior, unchanged. On startup the backend creates the first Superadmin **only if** no Superadmin exists yet **and** both `BOOTSTRAP_SUPERADMIN_USERNAME` and `BOOTSTRAP_SUPERADMIN_PASSWORD` are non-blank. The password is stored as a BCrypt hash. If a Superadmin already exists (for example in the persisted `postgres-data` volume), the variables are ignored and changing them has no effect. If the variables are blank, creation is skipped. Each case writes an INFO log line (without the password).

The traffic generators need an existing Superadmin account, so set both variables before the first start.

## Demonstration endpoints

Read from `SecurityConfig` and the controllers:

| Method and path | Authorization | Notes |
|---|---|---|
| `GET /health` | none (public) | `{"groups":["liveness","readiness"],"status":"UP"}`; used by the Docker healthcheck |
| `GET /metrics` | none (public) | Prometheus text format from Actuator/Micrometer |
| `POST /api/auth/login` | none (public) | JSON body `username`, `password`; 200 returns an `accessToken`; wrong user, wrong password or inactive account returns an empty 401 and a WARN log |
| `GET /api/auth/user` | any authenticated user (Bearer JWT) | Profile of the logged-in account |
| `GET /api/superadmin/schools` | role `SUPERADMIN` | Read-only list; `[]` is a normal answer |

The generators create no schools, users or announcements.

## Traffic generators

Both scripts do the same: a health check, then 6 rounds (default) of login, `GET /api/auth/user` and `GET /api/superadmin/schools`, with 3 deliberate failed logins using a fictional user (HTTP 401, not 5xx). They use an **existing Superadmin** account and ask for the username and a hidden password unless `CB_TRAFFIC_USERNAME` / `CB_TRAFFIC_PASSWORD` are set for that process. Plain `http://` is accepted only for loopback addresses (`localhost`, `127.0.0.1`, `[::1]`); any other host requires `https://`.

PowerShell (Windows PowerShell 5.1+, normal PowerShell window):

```powershell
.\scripts\generate-traffic.ps1
.\scripts\generate-traffic.ps1 -BaseUrl http://localhost:8080 -Rounds 10 -DelaySeconds 30 -FailedLogins 3
```

Bash (Git Bash on Windows, or a Linux/macOS terminal). Run it directly in Git Bash, not through PowerShell: a hidden password prompt was hard to use when Bash was started from PowerShell (see [lessons learned](docs/esof401/lessons-learned.md)).

```bash
bash scripts/generate-traffic.sh
bash scripts/generate-traffic.sh http://localhost:8080 10 30 3   # BASE_URL ROUNDS DELAY_SECONDS FAILED_LOGINS
```

A default run takes about two minutes and ends with a summary (`Successful`, `Expected negative (401)`, `Unexpected errors`); the exit code is 0 only without unexpected errors.

## Grafana dashboard

1. Open <http://localhost:3000> and log in with `GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD` from your `.env` (anonymous access and sign-up are disabled).
2. Open **Dashboards → ClassBridge → "ClassBridge – Ömer Faruk Ölünk (20222022425)"**.
3. Panels: **HTTP Request Count**, **Average Response Time**, **HTTP Server Error Rate**. `/health` and `/metrics` requests are excluded from these panels. Run a traffic generator and wait a few scrapes (15 s each) to see data.

The datasources (Prometheus default, Loki) and the dashboard are provisioned from files in `deploy/grafana/`; they are not edited in the UI.

## Prometheus targets and alerts

- Targets: <http://localhost:9090/targets> – job `classbridge`, `backend:8080/metrics`, should be **UP**.
- Alerts: <http://localhost:9090/alerts> – `BackendDown` (`up == 0` for 1 minute, critical) and `HighErrorRate` (5xx share above 5 % over 5 minutes, for 1 minute, warning). There is no Alertmanager; alerts are only visible on this page.
- Rule tests (`deploy/prometheus/alert-rules.test.yml`) can be run with `promtool test rules` if you have `promtool`; this README does not require it.

To see `BackendDown` fire, stop only the backend, wait about 1–2 minutes, then start it again:

```powershell
docker compose stop backend
docker compose start backend
```

## Loki log queries (Grafana → Explore → data source **Loki**)

```logql
{job="classbridge", service="backend", level="INFO"} |= "Login succeeded"
{job="classbridge", service="backend", level="WARN"} |= "Login failed"
{job="classbridge", service="backend"} | json | student_id="20222022425"
```

`level` is a Loki label created by Alloy from the JSON log field. Use your own `STUDENT_ID` value in the last query if you changed it. Failed-login WARN lines contain the submitted username but never the password or token. Alloy UI (component health): <http://localhost:12345>.

## GitHub Actions workflow

File: `.github/workflows/ci.yml` (workflow "ClassBridge CI").

- **Triggers:** push to `esof401-deploy` or `main`; pull request targeting `main`; manual run (`workflow_dispatch`).
- **1. Build and Test:** Ubuntu runner, temporary PostgreSQL 17 service container, Java 17 (Temurin), `./mvnw --batch-mode clean verify`. Test reports are uploaded as the `surefire-reports` artifact, also when tests fail.
- **2. Docker Package:** runs only if job 1 succeeded; `docker build` of `backend/` without pushing.
- **3. Publish to GHCR:** runs only after jobs 1 and 2, and only for a **push to `main`**. Pushes `ghcr.io/faruk5634/cb-esof401` with tags `latest` and the full commit SHA.
- Default permissions are `contents: read`; only job 3 has `packages: write`. Actions are pinned to commit SHAs. The workflow deploys nothing to any server.
- The database password and `JWT_SECRET` in the workflow are public, disposable CI-only values, not real credentials.

## GHCR image

The package is **Public**. Pull command:

```powershell
docker pull ghcr.io/faruk5634/cb-esof401:latest
```

I pulled this image with Docker Desktop and checked the OCI labels, but did not start it. It is only the published artifact of the backend; the Compose stack does not use it. Pulling it without logging in was not independently verified.

## Stop and restart safely

```powershell
docker compose stop            # stops containers, keeps containers, network and data
docker compose start           # starts them again
docker compose down            # removes containers and network; named volumes (data) are kept
docker compose up -d           # recreates and starts (add --build after backend code changes)
```

> `docker compose down -v` also deletes all named volumes (database, attachments, Grafana, Prometheus, Loki, Alloy data). Do not use it unless you really want to erase everything.

## Troubleshooting

| Symptom | Check |
|---|---|
| `... is not set. Copy .env.example to .env` | A required variable is missing in `.env` (applies to every `docker compose` command) |
| Backend stays `starting` | Wait for the 90 s start period; then `docker compose logs --tail 40 backend`. A `JWT_SECRET` that is not Base64 or shorter than 32 bytes stops the application |
| No logs in Loki / Grafana Explore | Is the project name `cb-esof401`? (`docker compose ls`). Run `docker compose logs --tail 30 alloy` and open <http://localhost:12345>. Generate some traffic first |
| Prometheus target DOWN | `docker compose ps backend`; test `curl.exe -s http://localhost:8080/health` |
| Dashboard panels show "No data" | Send traffic with a generator; panels exclude `/health` and `/metrics`, and the error-rate panel is empty when there is no traffic or the backend is down |
| Cannot log in to Grafana | The admin password from `.env` is applied only on the first start; later changes need a Grafana password reset |
| Port already in use | Another program uses 8080, 9090, 3000 or 12345; stop it before `docker compose up` |
| PowerShell splits a flag such as `-config.file=...` | Quote the argument: `'-config.file=...'` |
| `.sh` script fails with `\r` errors | `.gitattributes` forces LF for `*.sh`; re-clone instead of converting line endings by hand |

## Security considerations

- The local, Git-ignored `.env` is the configuration source for real values; `.env.example` contains placeholders only and the CI values are public and disposable. Docker Compose injects the required values into the container environments, so anyone with sufficient Docker or host access (for example `docker inspect` or a shell in a container) can read them. This is local secret handling for a demonstration, not a production secret-management system.
- The backend container runs as the non-root user `app`; Alloy runs as the non-root user `alloy`.
- PostgreSQL and Loki have no published host ports. Prometheus, Grafana and the Alloy UI are bound to `127.0.0.1`. Grafana requires a login.
- **The backend port 8080 is published on all interfaces** in the current Compose file, and `/health` and `/metrics` are public (no authentication). Treat the machine's network accordingly.
- Alloy mounts `/var/run/docker.sock` with `:ro`. That only protects the socket file; the Docker API stays powerful, so socket access is privileged in practice.
- Failed-login logs include the username (a deliberate, approved choice); passwords and tokens are never logged.
- Intended use: local academic demonstration. This is **not** a hardened production setup.

## Known limitations

- Local demonstration only: no TLS, no high availability, no automatic production deployment, no Alertmanager notifications.
- Loki is a single instance with local filesystem storage on a Docker volume.
- The React frontend is **not** part of the Compose deployment (only the backend and its supporting services are containerized).
- Not demonstrated live: an HTTP 500, an ERROR-level log in Loki, or a firing `HighErrorRate` alert. INFO and WARN logs were verified live in Loki. ERROR logging (`RecoveryEmailService`, delivery failure, exception type only) was verified only by an isolated automated test (1 test, 0 failures, Java 17.0.19). The rebuilt backend was started alone (`docker compose up -d --build --no-deps backend`, build 46.6 s); health was UP, the Prometheus target was UP, a short traffic run gave 4 successful, 1 expected 401 and 0 unexpected errors, and the new INFO and WARN logs with `student_id` appeared in Loki. The full test suite has not been rerun since this change (25 tests expected, pending CI). `HighErrorRate` was tested only with synthetic `promtool` data. `BackendDown` was demonstrated manually by stopping the backend.
- Loki's `/ready` once returned HTTP 503 and later returned `ready` without any intervention (cause unknown). Alloy once logged a batch of older entries rejected by Loki ("entry too far behind", HTTP 400) and dropped it; why those entries were sent again was not established. Current log delivery was verified, but lossless log delivery is not claimed.
- A complete fresh-clone runtime test was **not** performed. The fresh-clone check is configuration validation only, combined with the runtime evidence above.
- The PowerShell and Bash generators were run live on Windows (PowerShell and Git Bash). Native Linux and macOS runs were not performed.
- The first GHCR publish on `main` failed with `denied` and succeeded on re-run without any change; the exact cause is unknown. Anonymous pulling of the Public package was not independently verified.
- Response-time values in the docs are single local observations, not benchmarks.

## Documentation

- [Architecture diagrams and explanation](docs/esof401/architecture.md)
- [Configuration explanations (every step a–f)](docs/esof401/config-explanations.md)
- [Tool choices and alternatives](docs/esof401/tool-choices.md)
- [Lessons learned](docs/esof401/lessons-learned.md)
- Original ClassBridge documents: [Project Scope](docs/PROJECT_SCOPE.md), [Data Model](docs/DATA_MODEL.md), [Technical Architecture](docs/TECHNICAL_ARCHITECTURE.md)

## AI assistance statement

AI tools were used in this project, as allowed by the assignment when stated. **Claude Code** assisted with implementation, configuration, tests, debugging and documentation in this repository. **ChatGPT and Claude (chat)** assisted with planning, explanations, review and troubleshooting, including drafting some technical material. I ran and checked the system manually on my own computer (runtime verification, GitHub runs, GHCR checks), captured the evidence screenshots and reviewed the work. The configuration and documentation were therefore not written without AI assistance.

---

## Original ClassBridge application

*Reused application. The text below is the original project description, kept for reference. The non-Docker development instructions below are **separate from the assignment quick start** above; the Compose deployment does not need a local `classbridge_dev` database, Node.js or a host Java installation.*

ClassBridge is a multi-tenant school communication and administration prototype for school staff, students, and parents. It provides role-specific workspaces, school and account administration, class announcements with private attachments, in-app conversations, and account profile settings. It is a development-environment prototype, not a production service.

### Project layout

- `backend/` — Java 17, Spring Boot, Spring Security, PostgreSQL, and Flyway.
- `frontend/` — React, TypeScript, and Vite single-page application.
- `docs/` — active product scope, data model, and technical architecture.
- `deploy/`, `scripts/`, `docker-compose.yml`, `.github/` — added for the ESOF401 assignment.

### Local development (without Docker)

Prerequisites: Java 17 or later, Node.js compatible with Vite 8, npm, and PostgreSQL.

1. Create a local PostgreSQL database named `classbridge_dev` (or choose another name in `DB_URL`).
2. Set `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, and `JWT_SECRET` in the backend process environment. `JWT_SECRET` must be Base64-encoded random bytes and decode to at least 32 bytes. Do not commit secrets.
3. Optionally set `BOOTSTRAP_SUPERADMIN_USERNAME` and `BOOTSTRAP_SUPERADMIN_PASSWORD` to create the initial Superadmin on an empty database. The password is stored as a BCrypt hash.
4. Start the backend from `backend/` with `./mvnw spring-boot:run` (macOS/Linux) or `./mvnw.cmd spring-boot:run` (Windows).
5. Start the frontend from `frontend/` with `npm install` and `npm run dev`.

Flyway applies database migrations when the backend starts. Local attachment bytes are stored outside the repository in `${user.home}/.classbridge/attachments` by default; set `CLASSBRIDGE_ATTACHMENT_STORAGE_DIR` to use a different local directory (the Compose stack sets it to the `attachments` volume).

### Checks

- Frontend production build: `npm run build` from `frontend/`.
- Frontend lint: `npm run lint` from `frontend/`.
- Backend tests: `./mvnw test` from `backend/` (Windows: `./mvnw.cmd test`). The backend requires a reachable configured PostgreSQL database and a valid `JWT_SECRET` for application-context tests. Do not point them at a database you care about; use a throw-away one.

### Product and security notes

The backend is authoritative for role, school, class, parent-child, and conversation access. Read [Project Scope](docs/PROJECT_SCOPE.md), [Data Model](docs/DATA_MODEL.md), and [Technical Architecture](docs/TECHNICAL_ARCHITECTURE.md) for the current product rules and technical boundaries.

The repository includes targeted backend authorization and policy tests. Before a public SaaS launch, broader tenant-isolation coverage and production-specific work remain: HTTPS termination, managed secrets, rate limiting and abuse monitoring, backups and restore drills, operational logging/monitoring, dependency and security scans, and end-to-end verification. Local file storage must also be replaced or operationally managed for a multi-instance deployment.
