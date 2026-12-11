#!/bin/sh
# Build on Vercel (or any host): migrate, seed the demo data once, then build.
# Migrations use the direct connection: DATABASE_URL on Prisma Postgres, DATABASE_URL_UNPOOLED on Neon.
# At runtime the app prefers DATABASE_URL_POOLED when set (see src/lib/db.ts).
set -e
MIGRATE_URL="${DATABASE_URL_UNPOOLED:-${POSTGRES_URL_NON_POOLING:-$DATABASE_URL}}"
DATABASE_URL="$MIGRATE_URL" npx prisma migrate deploy
DATABASE_URL="$MIGRATE_URL" npx tsx prisma/seed-if-empty.ts
npx next build
