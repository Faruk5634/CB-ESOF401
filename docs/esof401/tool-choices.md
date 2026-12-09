# ESOF401 – Tool Choices

Student: Ömer Faruk Ölünk (20222022425)

For each phase I name the tool I used, one alternative from the same phase, and why I chose as I did. These are choices for **this** small project on one Windows laptop, not general rankings. I did not run the alternatives, and I made no performance measurements, so no speed or resource numbers are claimed.

| Phase | Chosen | Alternative compared |
|---|---|---|
| Packaging | Docker (Engine + Compose) | Podman |
| Deployment (CI/CD) | GitHub Actions | Jenkins |
| Monitoring | Prometheus + Grafana | Zabbix |
| Logging (**optional bonus 4th tool**) | Grafana Loki + Grafana Alloy | Elasticsearch-based stack (ELK) |

## 1. Packaging – Docker instead of Podman

**Why Docker.** Docker Desktop was already installed and working on my Windows machine, and Docker Compose describes all six services in one `docker-compose.yml`. The same Docker image build runs locally and on the GitHub Actions runner. Alloy discovers containers through the Docker API, so Docker's socket and Compose labels are part of the design.

**Podman** is a Docker-compatible container tool that does not need a central daemon and is designed to run containers rootless. It can run many Dockerfiles and can work with Compose files.

| | Docker | Podman |
|---|---|---|
| Advantage for this project | Already installed; documentation and examples match the images I used; Compose and the Docker socket are what Alloy expects | Daemonless and rootless by design, which may reduce privilege exposure; its API or socket access would still be security-sensitive |
| Disadvantage for this project | The Docker daemon and its socket are privileged (see the Alloy socket note in the README) | I did not try it; Compose and socket behavior on Windows may differ, and Alloy's Docker discovery config would need to be re-checked |

**Decision.** Docker, because it was the lowest-risk way to get a working, explainable stack. Switching to Podman could be a worthwhile future experiment, but it is untested here.

## 2. Deployment – GitHub Actions instead of Jenkins

**Why GitHub Actions.** The code is already in a GitHub repository, so the workflow is a single YAML file (`.github/workflows/ci.yml`) stored next to the code. GitHub provides the runners, the temporary PostgreSQL service container, artifacts and the `GITHUB_TOKEN` for publishing to GHCR, so I run no server myself.

**Jenkins** is a self-hosted automation server configured with a `Jenkinsfile`. It is very flexible and common in industry, and it can run on private infrastructure.

| | GitHub Actions | Jenkins |
|---|---|---|
| Advantage for this project | Nothing to install or maintain; tight integration with pull requests and GHCR; free for public repositories | Control over where build execution takes place (for example on my own machine or server) |
| Disadvantage for this project | Tied to GitHub; the underlying runner infrastructure is managed by GitHub (job logs and runtime information are visible, but I do not control the machines) | I would need to install, secure and keep running a Jenkins server (and an agent with Docker) just for a small pipeline |

**Decision.** GitHub Actions, because it fits a public GitHub repository and keeps setup small. The pipeline builds, tests and packages, and publishes to GHCR only on a push to `main`.

## 3. Monitoring – Prometheus + Grafana instead of Zabbix

**Why Prometheus + Grafana.** Spring Boot Actuator with Micrometer exposes a `/metrics` endpoint in Prometheus format, so Prometheus only needs a four-line scrape job. The alert rules are plain files, and Grafana loads its datasources and the dashboard from files, so the whole monitoring setup is in Git and can be explained line by line. Grafana also shows Loki logs, so one UI serves both metrics and logs.

**Zabbix** is an open-source monitoring platform with its own server, database and web interface; it is often used for infrastructure monitoring with agents and templates and has built-in alerting and notifications.

| | Prometheus + Grafana | Zabbix |
|---|---|---|
| Advantage for this project | Pull model that matches the Micrometer endpoint; configuration as files; shared UI with Loki | Built-in notifications and a ready-made web UI with its own configuration database |
| Disadvantage for this project | No notifications without an extra component (Alertmanager was not added; alerts are only visible on the Prometheus Alerts page) | Another server and database to run, and application metrics from the Micrometer endpoint would need additional configuration that I did not explore |

**Decision.** Prometheus + Grafana, because they match how the application already exposes metrics. I did not test Zabbix, so this is a reasoned choice, not a measured comparison.

## 4. Logging (optional bonus work) – Loki + Alloy instead of an Elasticsearch-based stack

Centralized logging is the **optional fourth tool** of this assignment, in addition to the three required tools above.

**Why Loki + Alloy.** Loki indexes only labels (here `job`, `service`, `level`) and stores the log lines themselves as compressed chunks, so a single small container with filesystem storage is enough for a local demo. Alloy reads the backend container's logs and turns the JSON field `level` into a label, so Grafana Explore can filter by level and search text. Grafana is already part of the monitoring tool, so no extra UI is needed. I chose Alloy as the collector instead of Promtail.

**An Elasticsearch-based stack (ELK)** (Elasticsearch, Logstash or Beats, Kibana) indexes the content of log lines, which gives powerful full-text search and analysis, and Kibana is a rich log-exploration UI.

| | Loki + Alloy | ELK |
|---|---|---|
| Advantage for this project | Few moving parts (two extra containers); reuses Grafana; label-based filtering is enough for INFO/WARN and `student_id` queries | Richer search and analytics on log content; large ecosystem |
| Disadvantage for this project | Searching log content scans the lines of the selected streams rather than using a full-text index; the single-instance filesystem setup used here is not highly available | More components to configure and run, so more setup and maintenance for a small project; I did not try it |

**Decision.** Loki + Alloy, because the requirement was to show a search and a level filter, and this needed the least extra infrastructure. Limits of my setup: single Loki instance, local filesystem storage, and the Alloy access to the Docker socket (privileged, see the README security section).
