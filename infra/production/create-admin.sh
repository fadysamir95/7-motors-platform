#!/usr/bin/env bash
# Run ON THE SERVER (repository root), once, after the first start and BEFORE import-catalog.sh:
#   bash infra/production/create-admin.sh
# Creates the roles and the admin account (ADMIN_EMAIL in .env). The password is typed here and is not saved anywhere.
# It runs the seed, which also writes default vehicles and services, so it refuses once the shop has parts.
set -euo pipefail
DC="docker compose -f infra/production/docker-compose.yml --env-file infra/production/.env"
PARTS="$($DC exec -T postgres psql -U motors -d motors -tAc 'SELECT count(*) FROM "Product"' </dev/null)"
[ "$PARTS" = "0" ] || { echo "Refusing: the shop already has parts. To reset a password use prisma/reset-admin-password.ts."; exit 1; }
read -rsp "Admin password (12 characters or more): " SEED_ADMIN_PASSWORD || { echo "No password entered."; exit 1; }; echo
[ "${#SEED_ADMIN_PASSWORD}" -ge 12 ] || { echo "Too short."; exit 1; }
export SEED_ADMIN_PASSWORD
$DC exec -T -e SEED_ADMIN_PASSWORD api npx ts-node prisma/seed.ts
