#!/usr/bin/env bash
# Run ON THE SERVER (repository root), once, after the first start and the seed:  bash infra/production/import-catalog.sh catalog.tar.gz
# It REPLACES the catalog on the server, so it refuses when the shop already has orders, bookings or car listings.
set -euo pipefail
ARCHIVE="${1:?usage: import-catalog.sh catalog.tar.gz}"
DC="docker compose -f infra/production/docker-compose.yml --env-file infra/production/.env"
USED="$($DC exec -T postgres psql -U motors -d motors -tAc 'SELECT (SELECT count(*) FROM "Order") + (SELECT count(*) FROM "ServiceBooking") + (SELECT count(*) FROM "CarListing")')"
[ "$USED" = "0" ] || { echo "Refusing: the server already has orders, bookings or car listings."; exit 1; }
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
tar -xzf "$ARCHIVE" -C "$WORK"
$DC exec -T postgres psql -U motors -d motors -v ON_ERROR_STOP=1 --single-transaction -q < "$WORK/catalog.sql"
tar -C "$WORK/uploads" -cf - . | $DC exec -T api tar -C /app/apps/api/uploads -xf -
$DC exec -T postgres psql -U motors -d motors -tAc "SELECT 'parts', count(*) FROM \"Product\" UNION ALL SELECT 'vehicles', count(*) FROM \"VehicleModel\""
