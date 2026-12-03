#!/usr/bin/env bash
# Copies the catalog (vehicles, parts, stock, services, hours, settings) from the LOCAL dev database to a NEW remote
# database (e.g. Neon). It only READS from the local database; it never writes to it.
# It does NOT copy orders, bookings, customers, listings, carts, users or notifications.
#
# Before running: the remote database must already have the schema (`prisma migrate deploy`) and the seed
# (`prisma/seed.ts`, which creates the roles and the admin account).
#
#   TARGET_URL="postgresql://...neon.tech/neondb?sslmode=require" bash scripts/copy-catalog.sh
set -euo pipefail

: "${TARGET_URL:?Set TARGET_URL to the remote database connection string}"
case "$TARGET_URL" in
  *localhost*|*127.0.0.1*|*5435*) echo "Refusing: TARGET_URL points at a local database."; exit 1 ;;
esac

SOURCE_CONTAINER="${SOURCE_CONTAINER:-infra-postgres-1}"
SOURCE_DB="${SOURCE_DB:-motors}"
SOURCE_USER="${SOURCE_USER:-motors}"

remote_psql() { docker exec -i "$SOURCE_CONTAINER" psql "$TARGET_URL" "$@"; }

# Parents first (foreign keys).
TABLES=(
  VehicleModel VehicleModelImage VehicleGeneration EngineType VehicleVariant
  ProductCategory ProductCategoryTranslation
  Product ProductTranslation ProductImage ProductVehicleCompatibility ProductCompatibilityYear
  Inventory
  ServiceType ServiceTypeTranslation BusinessHour SystemSetting
)

# Reverse order for the truncate. CASCADE is safe here: the remote database is new and holds only seed data.
LIST=""; REV=""
for t in "${TABLES[@]}"; do LIST="$LIST -t 'public.\"$t\"'"; REV="\"public\".\"$t\",$REV"; done

echo "Emptying the seeded catalog on the remote database..."
remote_psql -v ON_ERROR_STOP=1 -c "TRUNCATE ${REV%,} RESTART IDENTITY CASCADE;"

echo "Copying catalog rows..."
docker exec "$SOURCE_CONTAINER" sh -c "pg_dump -U $SOURCE_USER -d $SOURCE_DB --data-only --no-owner $LIST" \
  | remote_psql -v ON_ERROR_STOP=1 -q

echo "Done. Row counts on the remote database:"
remote_psql -t -c "SELECT 'Product', count(*) FROM \"Product\" UNION ALL SELECT 'VehicleModel', count(*) FROM \"VehicleModel\" UNION ALL SELECT 'ServiceType', count(*) FROM \"ServiceType\";"
