#!/usr/bin/env bash
# Run on YOUR computer (repository root). Reads the local database and photos and writes catalog.tar.gz:
# vehicles, categories, parts, stock, services, working hours and saved messages, with the vehicle and part photos.
# No orders, bookings, customers, car listings or users.
set -euo pipefail
SOURCE_CONTAINER="${SOURCE_CONTAINER:-infra-postgres-1}"
OUT="${OUT:-catalog.tar.gz}"
TABLES=(VehicleModel VehicleModelImage VehicleGeneration EngineType VehicleVariant
  ProductCategory ProductCategoryTranslation
  Product ProductTranslation ProductImage ProductVehicleCompatibility ProductCompatibilityYear
  Inventory ServiceType ServiceTypeTranslation BusinessHour SystemSetting)
LIST=""; for t in "${TABLES[@]}"; do LIST="$LIST -t 'public.\"$t\"'"; done
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
{
  LAST=""; for t in "${TABLES[@]}"; do LAST="\"$t\",$LAST"; done
  echo "TRUNCATE ${LAST%,} CASCADE;"
  docker exec "$SOURCE_CONTAINER" sh -c "pg_dump -U motors -d motors --data-only --no-owner $LIST"
  # Test orders on this computer hold stock; the new shop has no orders.
  echo 'UPDATE public."Inventory" SET reserved = 0;'
} > "$WORK/catalog.sql"
mkdir -p "$WORK/uploads"
for d in vehicles parts; do
  if [ -d "apps/api/uploads/$d" ]; then cp -r "apps/api/uploads/$d" "$WORK/uploads/"; fi
done
tar -czf "$OUT" -C "$WORK" catalog.sql uploads
echo "Wrote $OUT"
