# Backend operations

Run these commands inside the Vagrant VM, from ~/naude.

## Inspect services

```bash
docker compose ps
docker compose logs --since 10m --timestamps backend
```

A running container is not necessarily healthy.
The backend Docker health check checks API liveness.

## Start services

```bash
docker compose up -d
```

This starts services in the background. PostgreSQL must pass its configured
health check before Compose starts the backend.

## Check liveness and readiness

```bash
curl --fail --silent --show-error --max-time 5 \
  --write-out '\nHTTP status: %{http_code}\n' \
  http://localhost:5000/api/health
```

Liveness checks whether the API responds with its expected health status.

```bash
curl --fail --silent --show-error --max-time 5 \
  --write-out '\nHTTP status: %{http_code}\n' \
  http://localhost:5000/api/ready
```

Readiness executes a read-only database query.
HTTP 200 means the query succeeded.
HTTP 503 means the readiness check failed.

Readiness does not prove schema completeness or every application feature.

## Apply backend changes

Source files are mounted into the development container.
Automatic watch mode is disabled.

After changing backend source code:

```bash
docker compose restart backend
```

After changing the Dockerfile or image contents:

```bash
docker compose up -d --build --no-deps backend
```

After changing backend environment variables or service settings in Compose:

```bash
docker compose up -d --no-deps --force-recreate backend
```

These operations briefly interrupt the API.

Restarting does not apply changed Compose settings.
Backend dependencies and package manifests come from the image.
Only src, test, db, and scripts are mounted from the development checkout.

After changing backend/package.json or backend/package-lock.json,
rebuild and recreate the backend:

```bash
docker compose up -d --build --no-deps --force-recreate backend
```

Verify installed dependencies, API health, and database readiness afterward.
A restart alone does not apply dependency-manifest changes.

## Stop and start the backend

Stop only the backend:

```bash
docker compose stop backend
```

The backend handles SIGTERM by:
1. Stopping new HTTP connections.
2. Waiting for active requests to finish.
3. Stopping session-store background cleanup.
4. Closing the shared PostgreSQL pool.
5. Exiting.

The application enforces a 15-second shutdown deadline.
Compose allows 20 seconds before forcibly terminating the container.

Inspect shutdown evidence before starting it again:

```bash
docker compose logs --tail 30 backend
docker inspect naude-backend --format 'ExitCode={{.State.ExitCode}} OOMKilled={{.State.OOMKilled}}'
```

A successful shutdown logs "Graceful shutdown complete" and exits with code 0.
Closing the database pool does not delete database records.

Start the existing backend container again:

```bash
docker compose start backend
```

## Verify after a change

```bash
docker compose ps
docker compose exec -T backend node scripts/healthcheck.js
curl --fail --silent --show-error --max-time 5 \
  --write-out '\nHTTP status: %{http_code}\n' \
  http://localhost:5000/api/ready
```

Docker health may initially show "starting".
Confirm it becomes "healthy" and readiness returns HTTP 200.

An unhealthy Docker health status does not automatically restart the container.

## Troubleshoot an unhealthy backend

1. Record the time and failing command's output.
2. Inspect container state and recent logs before restarting.
3. Compare liveness and readiness.
4. Correct the identified cause.
5. Verify health and readiness again.

```bash
docker compose ps
docker compose logs --since 10m --timestamps backend
docker inspect naude-backend --format '{{json .State.Health}}'
```

Interpret the results:

- Liveness passes but readiness fails: the API responds, but its database
  readiness query failed or timed out.
- Both fail: investigate backend startup, networking, and application errors.
- Docker reports healthy but readiness fails: Docker checks liveness only.

When database readiness fails, inspect PostgreSQL logs:

```bash
docker compose logs --since 10m --timestamps db
```

Review logs for sensitive information before sharing them.

Do not delete database volumes to fix an application health failure.
Do not use docker compose down -v as a routine troubleshooting step.
See docs/backup-runbook.md for backup checks and restore precautions.
