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
