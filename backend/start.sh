#!/usr/bin/env sh
set -eu

# Run Alembic migrations if revisions exist; otherwise app lifespan creates baseline tables safely.
if [ -d "migrations/versions" ] && [ "$(ls -A migrations/versions 2>/dev/null)" ]; then
  alembic upgrade head
fi

exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --workers "${WEB_CONCURRENCY:-2}"
