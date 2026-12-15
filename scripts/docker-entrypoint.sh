#!/bin/sh
set -eu
if [ "${STORAGE_MODE:-memory}" = "postgres" ]; then
  node dist/src/shared/db/migrate.js --structural
  node dist/src/shared/db/migrate.js --indexes
fi
exec node dist/src/server.js
