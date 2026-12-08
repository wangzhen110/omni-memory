#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
#
# Optional: build a Node binary whose bundled SQLite has FTS5. Prebuilt Node
# binaries on some Linux distributions do not enable FTS5; the product then
# degrades to LIKE. Run this only when you need FTS5 on a Linux host.
#
#   bash scripts/build-node-fts5.sh
#   .tools/node-fts5/bin/node scripts/check-fts5.mjs --require
#
# This is intentionally not part of setup: a source build takes several
# minutes and needs a C++ toolchain. It never touches the installed Node.

set -euo pipefail

VERSION="${NODE_VERSION:-22.13.0}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/.tools/node-fts5"
SRC="$ROOT/.tools/node-src-$VERSION"

if [ -x "$OUT/bin/node" ]; then
  "$OUT/bin/node" "$ROOT/scripts/check-fts5.mjs" --require >/dev/null 2>&1 && {
    echo "already built: $OUT/bin/node"
    exit 0
  }
fi

command -v curl >/dev/null || { echo "curl is required" >&2; exit 1; }
command -v make >/dev/null || { echo "make is required" >&2; exit 1; }
command -v g++ >/dev/null || { echo "g++ is required" >&2; exit 1; }

mkdir -p "$ROOT/.tools"
if [ ! -d "$SRC" ]; then
  echo "downloading Node $VERSION source..."
  curl -fsSL "https://nodejs.org/dist/v$VERSION/node-v$VERSION.tar.gz" -o "$ROOT/.tools/node-v$VERSION.tar.gz"
  tar -xzf "$ROOT/.tools/node-v$VERSION.tar.gz" -C "$ROOT/.tools"
  mv "$ROOT/.tools/node-v$VERSION" "$SRC"
fi

cd "$SRC"
# --experimental-sqlite builds node:sqlite; Node's bundled SQLite is compiled
# with FTS5 in the source build (the prebuilt Linux binaries may omit it).
./configure --prefix="$OUT" --experimental-sqlite --without-npm
make -j"$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2)"

echo "built: $OUT/bin/node"
"$OUT/bin/node" "$ROOT/scripts/check-fts5.mjs" --require
