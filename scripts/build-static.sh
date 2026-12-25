#!/usr/bin/env bash
# Static (GitHub Pages) build:
# - NEXT_PUBLIC_STATIC_EXPORT=1 turns on output:"export" + basePath (see next.config.ts)
# - src/app/api is temporarily moved aside because Next.js cannot export
#   server route handlers; the in-browser staticApi shim (src/lib/staticApi.ts)
#   answers /api/* calls on Pages instead. The folder is always restored,
#   even if the build fails.
set -e
cd "$(dirname "$0")/.."
export NEXT_PUBLIC_STATIC_EXPORT=1

restore() {
  if [ -d api-server-backup ]; then
    rm -rf src/app/api
    mv api-server-backup src/app/api
  fi
}
trap restore EXIT

if [ -d src/app/api ]; then
  mv src/app/api api-server-backup
fi

npm run build
