#!/usr/bin/env bash
# Database and uploaded files into backups/, keeping the last 14 days. Run from cron, for example daily at 03:00:
#   0 3 * * * cd /opt/7motors && bash infra/production/backup.sh >> backups/backup.log 2>&1
# Copy the backups to another place as well: a backup on the same server is lost with the server.
set -euo pipefail
DC="docker compose -f infra/production/docker-compose.yml --env-file infra/production/.env"
mkdir -p backups
STAMP="$(date +%F-%H%M)"
$DC exec -T postgres pg_dump -U motors -d motors --no-owner | gzip > "backups/db-$STAMP.sql.gz"
$DC exec -T api tar -C /app/apps/api/uploads -czf - . > "backups/uploads-$STAMP.tar.gz"
find backups -name '*.gz' -mtime +14 -delete
echo "Backup $STAMP done"
