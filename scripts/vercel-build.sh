#!/bin/sh
# Build on Vercel (or any host): migrate, seed the demo data once, then build.
# Migrations use the direct (unpooled) connection when the host provides one, e.g. Neon's DATABASE_URL_UNPOOLED.
set -e
MIGRATE_URL="${DATABASE_URL_UNPOOLED:-${POSTGRES_URL_NON_POOLING:-$DATABASE_URL}}"
DATABASE_URL="$MIGRATE_URL" npx prisma migrate deploy
DATABASE_URL="$MIGRATE_URL" npx tsx prisma/seed-if-empty.ts
npx next build
