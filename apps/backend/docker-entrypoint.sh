#!/bin/sh
set -e

if [ "${RUN_MIGRATIONS}" = "true" ]; then
  echo "Running Prisma migrations..."
  ./node_modules/.bin/prisma migrate deploy --schema=./prisma/schema.prisma
fi

exec "$@"
