#!/bin/sh
# Ajusta permisos de /data (montado desde el HomeLab) y arranca como usuario sin privilegios.
set -e
if [ "$(id -u)" = "0" ]; then
  chown -R node:node /data
  exec su-exec node "$@"
fi
exec "$@"
