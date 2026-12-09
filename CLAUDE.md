# CB-ESOF401 project rules

This folder is a separate copy of my ClassBridge project. I use it only for my ESOF401 (Software Deployment and Maintenance) final assignment. It must never be pushed to, or mixed with, the original ClassBridge repository.

## Rules

- Work only on branch `esof401-deploy`. Never commit to `main`.
- Never run `git push`. Give me the exact git commands and I will run them myself.
- Do not change business logic or remove features. Only add deployment and observability pieces.
- Private assignment materials and the approved plan are stored locally in the ignored `assignment/` directory. If available, read `assignment/plan.md` first. Never commit this directory. If the plan is missing, ask the user.
- Never commit, print or log secrets (passwords, tokens, `JWT_SECRET`, `.env`). Use environment variables and `.env.example`.
- Ask me before any destructive command (`docker compose down -v`, `git reset --hard`, deleting files).
- Do not install plugins, skills or tools without asking me first.

## How to work with me

- I am a student and must be able to explain every config line in an oral exam. After each step, explain the key lines in simple Turkish and save English notes in `docs/esof401/`.
- Work on one step at a time. Stop after each step and tell me what to run, what to check and what to screenshot.
- Keep answers short. When command output is long, show only the last 30-40 lines.
- Keep configs as simple as possible.

## Stack

Java 17, Spring Boot 4.x (`backend/`), React + TypeScript (`frontend/`, not containerized for this assignment), PostgreSQL, Flyway, Maven wrapper. Docker Desktop runs on this Windows machine.
