# ESOF401 – Architecture

Student: Ömer Faruk Ölünk (20222022425)

Two diagrams: the runtime architecture of the Docker Compose stack, and the GitHub Actions workflow. Both are written in Mermaid, which GitHub renders directly in Markdown. Facts come from `docker-compose.yml`, `deploy/` and `.github/workflows/ci.yml`.

## 1. Runtime architecture

```mermaid
flowchart LR
    client["Client<br/>browser, curl, Postman"]
    gen["Traffic generators<br/>scripts/generate-traffic.ps1 and .sh"]
    me["Student's browser<br/>Grafana, Prometheus, Alloy UI"]

    subgraph host["Windows host - Docker Desktop"]
        engine["Docker Engine<br/>captures container stdout as logs<br/>API socket /var/run/docker.sock"]

        subgraph net["Default Compose network of project cb-esof401"]
            backend["backend<br/>ClassBridge Spring Boot<br/>port 8080"]
            postgres[("postgres:17<br/>port 5432<br/>internal only")]
            prometheus["prometheus v3.16.0<br/>port 9090"]
            grafana["grafana 13.3.2<br/>port 3000"]
            alloy["alloy v1.22.0<br/>UI port 12345<br/>runs as user alloy"]
            loki[("loki 3.7.11<br/>port 3100<br/>internal only")]
        end

        v1[/"volume attachments"/]
        v2[/"volume postgres-data"/]
        v3[/"volume prometheus-data"/]
        v4[/"volume grafana-data"/]
        v5[/"volume loki-data"/]
        v6[/"volume alloy-data"/]
    end

    client -->|"HTTP, host port 8080 on all interfaces"| backend
    gen -->|"HTTP, localhost:8080"| backend
    backend -->|"JDBC"| postgres

    prometheus -->|"scrape GET /metrics every 15 s"| backend
    grafana -->|"PromQL queries"| prometheus

    backend -.->|"1. writes JSON logs to stdout"| engine
    alloy -->|"2. Docker API through the mounted socket (:ro): discover containers, read logs"| engine
    alloy -->|"3. pushes log entries, adds label level"| loki
    grafana -->|"4. LogQL queries"| loki

    me -->|"127.0.0.1:3000"| grafana
    me -->|"127.0.0.1:9090"| prometheus
    me -->|"127.0.0.1:12345"| alloy

    backend --- v1
    postgres --- v2
    prometheus --- v3
    grafana --- v4
    loki --- v5
    alloy --- v6
```

### Plain-English explanation

- **Request flow.** A client or one of the traffic generators sends HTTP requests to the backend on host port 8080. The backend talks to PostgreSQL over JDBC inside the Compose network. PostgreSQL has no published host port; it is meant to be reached only through the Compose network.
- **Metrics flow (pull).** The backend exposes `/metrics`. Prometheus visits `backend:8080/metrics` every 15 seconds and stores the numbers. The backend does not send anything to Prometheus. Grafana asks Prometheus for data when a dashboard is opened. Alert rules (`BackendDown`, `HighErrorRate`) are checked by Prometheus and are shown on its Alerts page; there is no Alertmanager.
- **Log flow.** (1) The backend writes JSON logs (with `student_id`) to stdout. (2) Docker Engine captures them as container logs; Alloy talks to the Docker API through the mounted socket to discover containers and read their logs, and is configured to collect only the `backend` container of the `cb-esof401` project. (3) Alloy turns the JSON field `level` into a label and pushes the entries to Loki. (4) Grafana queries Loki in Explore. The socket is only the way to reach the Docker API; it does not store logs. Logs are stored by Loki (volume `loki-data`). The backend has no direct connection to Alloy or Loki.
- **Ports.** Only the backend is published on all interfaces (`8080:8080`). Prometheus (9090), Grafana (3000) and the Alloy UI (12345) are published on `127.0.0.1` only, so they work from this computer but not from the network. PostgreSQL (5432) and Loki (3100) have no published host ports and are intended to be used through the Compose network only.
- **Volumes.** Six named volumes keep data when containers are removed: `postgres-data` (database), `attachments` (uploaded files), `prometheus-data`, `grafana-data`, `loki-data`, `alloy-data` (Alloy's read positions).
- **Docker socket.** Alloy needs the socket to find and read container logs. `:ro` only stops changes to the socket file; the Docker API behind it is still powerful, so this access counts as privileged. Alloy runs as a non-root user with group `0` to be able to open the socket on Docker Desktop.
- **Project name.** `docker-compose.yml` sets `name: cb-esof401`, and Alloy's filter matches the Compose label `com.docker.compose.project=cb-esof401`. Under normal defaults the name no longer depends on the clone or ZIP folder name. An explicit `-p` option or `COMPOSE_PROJECT_NAME` would override it, and Alloy would then find no backend.
- **Not shown.** The React frontend is not part of this Compose deployment.

## 2. GitHub Actions workflow

```mermaid
flowchart TD
    p1["Push to esof401-deploy"]
    p2["Pull request to main"]
    p3["Push to main"]
    p4["Manual run<br/>workflow_dispatch"]

    p1 --> wf
    p2 --> wf
    p3 --> wf
    p4 --> wf

    wf["Workflow: ClassBridge CI<br/>default permissions: contents read"]

    wf --> j1["Job 1: Build and Test<br/>PostgreSQL 17 service container<br/>mvnw clean verify"]
    j1 -.->|"upload attempted even on failure"| art[/"Artifact: surefire-reports"/]

    j1 -->|"success"| j2["Job 2: Docker Package<br/>docker build, no push"]
    j1 -->|"failure"| stop["Pipeline stops<br/>jobs 2 and 3 are skipped"]

    j2 -->|"success"| cond{"Is this a push<br/>to main?"}
    j2 -->|"failure"| stop

    cond -->|"no: branch push, pull request, manual run"| skip["Job 3 skipped<br/>nothing is published"]
    cond -->|"yes"| j3["Job 3: Publish to GHCR<br/>packages: write, only this job"]

    j3 --> img[("ghcr.io/faruk5634/cb-esof401<br/>tag latest<br/>tag full commit SHA")]

    img -.-> nodep["No automatic deployment to any server<br/>Compose runs on the student's own computer"]
```

### Plain-English explanation

- **Triggers.** The workflow starts on a push to `esof401-deploy` or `main`, on a pull request that targets `main`, or when started by hand. A push to any other branch does not start it.
- **Job 1 – Build and Test.** A fresh Ubuntu runner starts a temporary PostgreSQL database, sets up Java 17 and runs `./mvnw --batch-mode clean verify`, which compiles the code and runs all tests (Flyway migrations run when the Spring context starts). The upload of the test reports (`surefire-reports` artifact) is attempted even when earlier steps fail, so a failure can be inspected; if no report files were generated (for example the build failed before any test ran), the artifact may be absent and the step only warns.
- **Job 2 – Docker Package.** Starts only if job 1 succeeded. It builds the backend image from `backend/Dockerfile` to prove the image can be built. It pushes nothing, and the image is not passed on to job 3.
- **Job 3 – Publish to GHCR.** Starts only if jobs 1 and 2 succeeded **and** the event is a push to `main`. It logs in to GHCR with the automatic, short-lived `GITHUB_TOKEN` and pushes two tags: `latest` (moves with each `main` build) and the full commit SHA (by convention it identifies the source revision, but registry tags can be overwritten; the image digest is the immutable content identifier). Job 3 builds the image again from the same Dockerfile; it does not transfer the exact image built in job 2. Only this job has `packages: write`.
- **Failure handling.** If a job fails, the jobs that depend on it (`needs`) are skipped, so a broken build is never published.
- **Why no deployment.** The pipeline stops at a published image. Nothing is deployed automatically; the stack is started by hand with Docker Compose, which builds the backend from the source in the repository rather than from GHCR.
- **CI values.** The CI database password and test `JWT_SECRET` are public, disposable values that exist only for the test run.
