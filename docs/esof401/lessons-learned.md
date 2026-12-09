# ESOF401 – Lessons Learned

Student: Ömer Faruk Ölünk (20222022425)

Problems I met while preparing the deployment, and how I solved them.

## 1. Java was not on PATH

**Problem:** The Maven wrapper (`mvnw`) could not find Java, because `java` was not on PATH.

**Cause:** JDK 17 was installed under the `.jdks` folder in my user profile, but not on PATH.

**Fix:** I set `JAVA_HOME` to that JDK 17 folder. The Maven wrapper uses `JAVA_HOME` to find `java` and `javac`.

**Lesson:** Build tools need an explicit JDK. In Docker this problem disappears, because the build image (`maven:3.10.0-eclipse-temurin-17`) already contains JDK 17.

## 2. Protecting the original database during tests

**Problem:** The tests start the full application with Flyway. Running them against my normal PostgreSQL (port 5432) could change the database of the original ClassBridge project.

**Fix:** I started a throwaway PostgreSQL container (`cb-test-pg`, `postgres:17`) on host port **5433** and pointed `DB_URL` at it only for the test run.

**Lesson:** Test and development data should be separated. The Compose setup in step b uses its own new volume and does not publish the database port at all. After step b was verified, `cb-test-pg` was removed.

## 3. Project moved out of OneDrive

**Problem:** The project was inside a OneDrive folder. OneDrive syncs files in the background while build tools (Maven `target/`, Git, Docker build context) are writing them.

**Fix:** I moved the assignment copy to `C:\dev\CB-ESOF401`.

**Lesson:** Keep build and Docker work in a plain local folder, not a cloud-synced one.

## 4. Spring Boot 4 test package change

**Problem:** The `@AutoConfigureMockMvc` package from older Spring Boot versions (`org.springframework.boot.test.autoconfigure.web.servlet`) is not the one used in Spring Boot 4.

**Cause:** Spring Boot 4 split test auto-configuration into modules. The annotation is now in `org.springframework.boot.webmvc.test.autoconfigure` (dependency `spring-boot-starter-webmvc-test`).

**Fix:** The test imports the annotation from the new package.

**Lesson:** After a major version upgrade, check the migration notes; package names can change.

## 5. Step b – Docker packaging

### Build-time checks (verified with Claude Code, using placeholder values)

- `docker compose config --quiet` fails with a clear message when `DB_USERNAME`, `DB_PASSWORD`, `JWT_SECRET` or `STUDENT_ID` is missing.
- With temporary placeholder values (not real secrets), `docker compose config --quiet` succeeds.
- `docker compose build backend` succeeds (`BUILD SUCCESS`, image `classbridge-backend:local`).
- A second build reuses the Maven layers (both Maven steps `CACHED`).
- The image runs as user `app` (UID 999, not root); entrypoint is `java -jar /app/app.jar`; port 8080 is exposed.
- `/data/attachments` is owned by `app` with mode `750`, and `app` can create a file there (tested inside the image, without a volume).
- `curl` exists in the runtime image (`/usr/bin/curl`), so the backend healthcheck can run.
- The build context contains only `.mvn`, `mvnw`, `mvnw.cmd`, `pom.xml` and `src` (no `target/`, `.git` or `.env`).
- `.env` is ignored by Git; `.env.example` is not ignored.
- Choosing the healthcheck tool: I did not assume `curl` exists. I checked the runtime image first (`command -v curl wget`); both exist in `eclipse-temurin:17.0.21.1_2-jre`.

### Verified manually by me with the real `.env`

All runtime checks that were open after the build passed:

- `docker compose up -d --build` created the Compose network and both named volumes.
- Both `postgres` and `backend` reached `healthy` in `docker compose ps`.
- Flyway applied 27 migrations on the new empty database (schema version 28).
- `GET http://localhost:8080/health` returned `{"status":"UP"}`; `GET /metrics` exposed `jvm_memory_used_bytes`.
- JSON logs contain `student_id` = `20222022425`; the Superadmin was bootstrapped.
- The `app` user (UID 999) can write to the mounted `attachments` volume (`WRITE-OK`).
- Data stayed after `docker compose down` and `docker compose up -d`.
- The real `.env` is excluded from Git.
- The temporary `cb-test-pg` container was removed. The Compose containers kept running normally, so they do not depend on it.
- All five Step b evidence screenshots were captured.

## 6. Step c – Prometheus and Grafana

### `grafana/grafana-oss` is no longer the image to use

**Problem:** I expected the OSS image to be `grafana/grafana-oss`. On Docker Hub its newest tag is 13.0.2, while Grafana's newest GitHub release is 13.3.2.

**Fix:** The official Grafana Docker documentation lists `grafana/grafana` as the Open Source edition. I use `grafana/grafana:13.3.2`.

**Lesson:** Check the vendor's current documentation, not old tutorials, when choosing an image repository.

### Newest Docker tag is not always the newest release

**Problem:** Docker Hub already had `grafana/grafana:13.3.3` (pushed the same day), but GitHub had no 13.3.3 release yet.

**Fix:** I chose 13.3.2, the newest version with a published, non-prerelease GitHub release. For Prometheus, Docker Hub also had `v3.17.0-rc.0` (a release candidate); I chose the stable `v3.16.0`.

**Lesson:** Pin a version that is officially released, not just the newest tag and never `latest` or `-rc`.

### No `curl` in the monitoring images

**Problem:** The backend healthcheck uses `curl`, but neither the Prometheus nor the Grafana image contains `curl`.

**Fix:** I checked inside each image with `command -v wget curl`: Prometheus has BusyBox `/bin/wget`, Grafana (Alpine) has `/usr/bin/wget`. Both healthchecks use `wget -q -O /dev/null <url>`.

### Metric names were checked, not guessed

The running backend exposes `http_server_requests_seconds_count` and `http_server_requests_seconds_sum` (a timer: no `_total` suffix) with labels `status` and `uri`. All PromQL uses exactly these names. Micrometer only creates a `status="500"` series after the first 500 response, so the queries had to handle a missing 5xx series (`or on() vector(0)` in the dashboard). promtool unit tests confirmed this.

### Required Grafana variables affect every Compose command

**Observation:** After adding `${GRAFANA_ADMIN_USER:?...}`, every `docker compose` command (even `docker compose ps`) stops with "GRAFANA_ADMIN_USER is not set" until the variables are in `.env`. The running containers are not affected.

**Fix:** Add `GRAFANA_ADMIN_USER` and `GRAFANA_ADMIN_PASSWORD` to `.env` before running any Compose command.

### Verified manually by me with the real `.env`

- `docker compose up -d prometheus grafana` started only the new services; `backend` and `postgres` were not recreated. All four services reached `healthy`.
- Prometheus Targets showed `backend:8080/metrics` UP.
- Grafana login worked; the datasource and the dashboard (correct name and student ID) were provisioned from files.
- Real traffic (1 successful login, 61 profile requests, 5 failed logins) showed about 67 requests on the dashboard, about 7.4 ms average response time (local demo value only, not a performance benchmark) and 0 % server errors. The 401 responses were correctly not counted as 5xx.
- Stopping only the backend made the target DOWN and BackendDown went Inactive → Pending → Firing; after starting the backend again the target was UP and the alert Inactive.
- HighErrorRate was verified only with synthetic promtool tests, not in the live application.
- All planned Step c evidence screenshots were captured.

## 7. Step d – Loki and Alloy

### The Loki image has no tool for a healthcheck

**Problem:** I wanted a healthcheck on `/ready`, but `docker run --entrypoint sh grafana/loki:3.7.11` failed with `exec: "sh": executable file not found`. Exporting the image file list showed only `/usr/bin/loki` (distroless image), and `loki -help` has no health sub-command.

**Fix:** No healthcheck for Loki (a command that cannot run would only make the container "unhealthy"). Alloy uses `depends_on: condition: service_started`, and readiness is checked manually through the Grafana container: `wget -qO- http://loki:3100/ready`.

### The Alloy image has no curl or wget

**Problem:** `command -v curl wget` found nothing in `grafana/alloy:v1.22.0` (Ubuntu 24.04).

**Fix:** `bash` exists, so the healthcheck uses bash's `/dev/tcp` to send `GET /-/ready`. I tested it inside the image: exit 0 with Alloy running, exit 1 without.

### Non-root Alloy and the Docker socket

**Problem:** The Alloy image runs as `root` by default. Inside a container on Docker Desktop the socket is `root:root` with mode `660`, so a non-root user cannot open it. A test with the non-root `curlimages/curl:8.23.0` container failed with `Could not connect to server`.

**Fix:** Run Alloy as its own user `alloy` and add only group `0` (`group_add`). The same test with `--group-add 0` returned `OK` from `/_ping`.

**Lesson:** Check the socket owner with `stat` before choosing users. `:ro` on the socket does not make the Docker API read-only.

### PowerShell splits `-config.file=…`

**Problem:** `docker run … grafana/loki:3.7.11 -config.file=/etc/loki/loki-config.yml -verify-config` failed with `flag provided but not defined: -config`.

**Cause:** PowerShell treats an unquoted argument starting with `-` and containing a `.` specially and splits it.

**Fix:** Quote the flags: `'-config.file=/etc/loki/loki-config.yml' '-verify-config'` → `config is valid`.

### Choosing image tags

Loki's Docker Hub tag list (sorted by date) shows only `main-…` development builds. I took the version from GitHub `releases/latest` (Loki 3.7.11, Alloy v1.22.0) and then checked that exactly these tags exist on Docker Hub.

### `Get-Credential` gave no usable prompt

**Problem:** For the Grafana datasource reload API I needed the Grafana admin login. `Get-Credential` did not show a usable credential prompt in my PowerShell session.

**Fix:** I opened a new normal PowerShell window, read the password with `Read-Host -AsSecureString` (input is hidden) and built a `PSCredential` object from the username and that secure string. With these credentials the reload API worked.

```powershell
$u = Read-Host "Grafana user"; $p = Read-Host "Grafana password" -AsSecureString; $c = New-Object System.Management.Automation.PSCredential($u, $p)
```

**Lesson:** Keep passwords out of commands and history; a hidden prompt plus `PSCredential` works when `Get-Credential` does not.

### The Compose project name is part of the configuration

The Alloy discovery filter matches `com.docker.compose.project=cb-esof401`. The name used to come from the folder name, so a ZIP download with another folder name would give Alloy no backend. `docker-compose.yml` now sets `name: cb-esof401` explicitly, which removes that dependence under normal defaults. Explicit overrides (`-p`, `COMPOSE_PROJECT_NAME`) still change the name and would break the Alloy filter again.

### ERROR logging was missing

Only INFO and WARN were logged by the application. A swallowed SMTP failure in `RecoveryEmailService` had no log at all. I added one ERROR line that logs only the exception type, and tested it with an isolated unit test (1 test, 0 failures, 0 errors; message `errorType=MailSendException`). I then rebuilt only the backend (46.6 s); health, Prometheus and a short traffic run were fine and new INFO/WARN logs reached Loki. Lesson: a failure that is caught and turned into a return value should still leave one safe log line. I did not trigger a live ERROR, so there is no Loki evidence for it. The full test suite was not rerun locally (25 tests expected, pending CI).

### Temporary Loki 503 and a rejected log batch

After the backend rebuild, the first Loki `/ready` check returned HTTP 503. A later check returned `ready` without any restart, configuration change or other action, so I do not know the cause. Alloy had also logged a batch that Loki rejected with HTTP 400 "entry too far behind"; Alloy reported dropping that batch. I did not establish why old entries were submitted again. Current delivery was confirmed (INFO and WARN with `student_id=20222022425` at 14:28:24 local time), but I cannot claim that no log lines are ever lost. **Lesson:** a green check after a red one is not an explanation; write down what is unknown.

### Fresh-clone verification method

I chose configuration validation of a fresh clone plus the runtime evidence above. I did not run a second stack, because the fixed project name and Alloy filter would need changes that make it a different configuration. A complete fresh-clone runtime test was therefore **not** performed.

### Verified manually by me

- `docker compose up -d loki alloy` started only the two new services; all six services were running and the existing four were not recreated.
- Loki `/ready` returned `ready` (checked through the Grafana container); all Alloy components were healthy.
- Docker socket access worked on Windows Docker Desktop for the non-root `alloy` user, and `discovery.docker.backend` found the backend (project `cb-esof401`, service `backend`).
- The datasource reload API loaded Loki without restarting Grafana; Prometheus stayed the default datasource.
- After 3 failed logins with fictional credentials, real backend JSON logs appeared in Grafana Explore. `|= "Login failed"` and `level="WARN"` worked, and `student_id` was visible in the original JSON line.
- Loki label values: `service` → `backend`, `job` → `classbridge`, so no other container was collected.
- ERROR-level logs were not demonstrated live in Loki. ERROR logging was added later in `RecoveryEmailService` and verified only by an isolated automated test; the rebuilt backend was then checked in the running stack (INFO and WARN in Loki only).
- All Step d evidence screenshots (20–28) were captured.

## 8. Step e – GitHub Actions

### `mvnw` is not executable in Git

`git ls-files -s backend/mvnw` shows mode `100644`. On Windows this is invisible, but an Ubuntu runner would fail with "Permission denied". `.gitattributes` already keeps LF line endings for `mvnw`, so only the executable bit was a problem. **Fix:** one workflow step, `chmod +x mvnw`, before running it. No repository files were changed.

### The test environment had to be read from the code

`contextLoads` needs a database and a Base64 `JWT_SECRET` of at least 32 bytes (`SecurityConfig`). A plain-text secret would fail at startup. I generated a public test value and checked its length (47 bytes).

### No local tools to run the workflow

Docker Desktop was not running, and neither Python, `actionlint` nor `gh` were installed, so in Step e I did not run `actionlint`, a fresh local Maven run or a fresh local Docker build. I validated the YAML with SnakeYAML from the Maven cache instead. The real result came from the first runs on GitHub (see below).

### Verified on GitHub

The feature-branch run passed (24 tests, 0 failures, 0 errors, 0 skipped) and skipped publishing. The pull request run passed. After the merge, the `main` run passed all three jobs on the second attempt.

### First GHCR publish failed with `denied`

**Problem:** On the first `main` run, Build and Test and Docker Package passed, `docker login` said `Login Succeeded` and all ten layers showed `Pushed`, but then the registry answered `error from registry: denied` and the step exited with code 1. The package had already been created. The token had `Packages: write` and the package listed this repository with the Admin role.

**What fixed it:** **Re-run failed jobs**. The second attempt succeeded. I changed no workflow file, added no permissions and made no Personal Access Token.

**Lesson:** The root cause is **not confirmed**. It may be a temporary registry-side problem, but I did not prove it. First check the token permissions and the package's Actions access, then re-run before changing the configuration.

### `docker login` credential warning

The login step printed a warning that the credential is stored unencrypted in a Docker config file. It was not an error. The runner is deleted after the job and the `GITHUB_TOKEN` expires, so I left it as it is.

### PowerShell quoting broke `docker image inspect --format`

**Problem:** A Go-template `--format` for the OCI labels failed in PowerShell with `template parsing error: template: :1: function "org" not defined`. The dots in label names such as `org.opencontainers.image.source` were not read as plain text.

**Fix:** I used `docker image inspect <image> | ConvertFrom-Json` and read the labels as PowerShell object properties. The `source` and `revision` labels were confirmed.

### Private assignment files were in the first commit

`assignment/` was committed in the first development commit, so it would have been published. I rebuilt the branch in an isolated worktree without those files (backups and checks first, same commit messages, all application and deployment changes kept), added `/assignment/` to `.gitignore`, and updated `CLAUDE.md`. Published SHAs are different from the earlier local ones. Only the clean branch was pushed. See the Step e section of `config-explanations.md` for the steps.

### Verified manually by me

- GHCR has both tags (`latest` and the full commit SHA), and the package is Public.
- I pulled the image with Docker Desktop (digest `sha256:46bd4963…c98cc035`) and confirmed the OCI labels. I did not start it.
- Not tested: anonymous pulling, and whether the Maven cache was a hit.
- Screenshots 29–41 were captured (41 in total).

### PowerShell variable names are case-insensitive (traffic generator summary failed)

**Problem:** I ran `scripts/generate-traffic.ps1` against the live stack. All HTTP requests behaved as expected (health 200, 6 × login/profile/schools 200, 3 deliberate failed logins 401), but the final summary printed `Unexpected errors: System.Collections.Hashtable` and the script failed at `if ($script:Bad -gt 0)` with `Cannot compare "System.Collections.Hashtable" because it is not IComparable`.

**Root cause:** The error counter `$script:Bad` and the failed-login response variable `$bad` (a hashtable) are the **same variable**, because PowerShell variable names are case-insensitive and both live in the script scope. The response overwrote the counter.

**Fix:** Renamed the counter to `$script:UnexpectedErrors` and the response to `$failedLoginResponse`. I checked the other names (`$Token`/`$token`, `$login`/`$loginJson`, `$Ok`, `$Neg`); function parameters are local, so they do not clash with script variables. HTTP behavior, parameters and security measures are unchanged.

**Verified with isolated mocks (no HTTP):** I ran a copy of the script with `Send-Request` replaced by a fake function. An all-success scenario printed `7 / 1 / 0` and exited 0; a scenario with a mocked HTTP 500 printed `5 / 1 / 2` and exited 1; the PowerShell parser reported 0 errors. The corrected script was then run live and completed: 19 successful, 3 expected negative, 0 unexpected errors (the final process exit code was not independently captured).

**Lesson:** Never use names that differ only by case in PowerShell, and use descriptive counter names. Test the summary and exit-code path, not just the requests.

### Hidden password prompt was hard to use when Bash was launched from PowerShell

**Problem:** When I started the Bash traffic generator from PowerShell, I had difficulty typing the password at the hidden prompt. `read -s` shows no characters and no asterisks, so it is easy to think nothing is being typed.

**What fixed it:** Running the script directly in Git Bash. The prompt then worked, and the full run completed (19 successful, 3 expected negative, 0 unexpected errors, exit code 0). No script change was needed.

**Root cause: not confirmed.** I did not investigate the terminal behavior, so I make no claim about why launching from PowerShell was difficult.

**Lesson:** Silent input shows nothing by design. Type the password and press Enter, and for Bash use Git Bash (or a Linux/macOS terminal) directly. Native Linux and macOS were not tested.

### Step f live verification summary
Both scripts ran live against the Compose stack with the existing SUPERADMIN account. Grafana (request count about 59, cumulative; average response time about 39 ms in this local environment; server error rate 0 %) and Loki (15 INFO `Login succeeded`, 7 WARN `Login failed`, 20 `student_id` logs in separate rolling 15-minute queries) showed the traffic, including earlier test runs. HTTP 401 is a 4xx and does not raise the 5xx error rate. There was no live 500, ERROR log or `HighErrorRate` alert demonstration. Screenshots 42–47 were captured (47 in total).
