#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
#
# Build a standalone POSIX installer. Linux produces a .deb; macOS produces a
# signed .pkg. Both bundle a Node runtime so the target machine does not need
# npm or a system Node.
#
# Usage:
#   scripts/build-installer-posix.sh [--out dist] [--node-version 24.23.0]
#   NODE_BIN=/path/to/node scripts/build-installer-posix.sh --skip-node-download
#
# The macOS .pkg is ad-hoc signed (`codesign --sign -`) because this repository
# does not own an Apple Developer ID. A production release must re-sign with
# `productsign --sign "Developer ID Installer: ..."`. The Linux .deb gets a
# detached GPG signature when gpg is available.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/dist"
NODE_VERSION="${NODE_VERSION:-24.23.0}"
SKIP_NODE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --out) OUT="$2"; shift 2 ;;
    --node-version) NODE_VERSION="$2"; shift 2 ;;
    --skip-node-download) SKIP_NODE=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
mkdir -p "$OUT"
VERSION="$(node -p "require('$ROOT/package.json').version")"
hash_file() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1"
  else
    sha256sum "$1"
  fi
}
OS="$(uname -s)"
ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) NODE_ARCH=x64; DEB_ARCH=amd64 ;;
  arm64|aarch64) NODE_ARCH=arm64; DEB_ARCH=arm64 ;;
  *) echo "unsupported architecture: $ARCH" >&2; exit 2 ;;
esac

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/omni-posix.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
APP="$STAGE/app"
mkdir -p "$APP"

copy_app() {
  tar -C "$ROOT" -cf - \
    --exclude=.git --exclude=node_modules --exclude=test --exclude=bench \
    --exclude=dist --exclude=.test-results.tap --exclude='.coverage-*' \
    lib hosts scripts models locale index.js client.js package.json icon.svg \
    README.md LICENSE LICENSING.md AGENTS.md cordis.patch.yml \
    | tar -C "$APP" -xf -
}

node_bin() {
  if [ "$SKIP_NODE" = "1" ]; then
    if [ -z "${NODE_BIN:-}" ] || [ ! -x "$NODE_BIN" ]; then
      echo "NODE_BIN is required with --skip-node-download" >&2
      exit 2
    fi
    printf '%s\n' "$NODE_BIN"
    return
  fi
  local base="node-v${NODE_VERSION}-${1}"
  local dir="$STAGE/$base"
  mkdir -p "$dir"
  if [ "$OS" = "Darwin" ]; then
    curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/${base}.tar.gz" | tar -C "$dir" -xzf -
    printf '%s\n' "$dir/$base/bin/node"
  else
    curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/${base}.tar.xz" | tar -C "$dir" -xJf -
    printf '%s\n' "$dir/$base/bin/node"
  fi
}

copy_app

if [ "$OS" = "Darwin" ]; then
  NODE_SRC="$(node_bin "darwin-${NODE_ARCH}")"
  PKGROOT="$STAGE/pkgroot"
  mkdir -p "$PKGROOT/usr/local/omni-memory/runtime/bin" "$PKGROOT/usr/local/bin"
  cp -R "$APP" "$PKGROOT/usr/local/omni-memory/app"
  cp "$NODE_SRC" "$PKGROOT/usr/local/omni-memory/runtime/bin/node"
  chmod 755 "$PKGROOT/usr/local/omni-memory/runtime/bin/node"
  cat > "$PKGROOT/usr/local/bin/omni" <<'SH'
#!/bin/sh
exec /usr/local/omni-memory/runtime/bin/node /usr/local/omni-memory/app/hosts/cli.mjs "$@"
SH
  chmod 755 "$PKGROOT/usr/local/bin/omni"
  COMPONENT="$STAGE/omni-memory-component.pkg"
  pkgbuild --root "$PKGROOT" --identifier com.omni.memory --version "$VERSION" --install-location / "$COMPONENT"
  PKG="$OUT/OmniMemory-${VERSION}-macos-${NODE_ARCH}.pkg"
  productbuild --package "$COMPONENT" "$PKG"
  codesign --force --sign - "$PKG"
  pkgutil --check-signature "$PKG" > "$PKG.signature.txt" 2>&1 || true
  hash_file "$PKG" | tee "$PKG.sha256"
  echo "installer=$PKG"
  exit 0
fi

if ! command -v dpkg-deb >/dev/null 2>&1; then
  echo "dpkg-deb is required to build the Linux package" >&2
  exit 2
fi
NODE_SRC="$(node_bin "linux-${NODE_ARCH}")"
PKGROOT="$STAGE/debroot"
mkdir -p "$PKGROOT/opt/omni-memory/runtime/bin" "$PKGROOT/usr/bin" "$PKGROOT/lib/systemd/user" "$PKGROOT/DEBIAN"
cp -R "$APP" "$PKGROOT/opt/omni-memory/app"
cp "$NODE_SRC" "$PKGROOT/opt/omni-memory/runtime/bin/node"
chmod 755 "$PKGROOT/opt/omni-memory/runtime/bin/node"
cat > "$PKGROOT/usr/bin/omni" <<'SH'
#!/bin/sh
exec /opt/omni-memory/runtime/bin/node /opt/omni-memory/app/hosts/cli.mjs "$@"
SH
chmod 755 "$PKGROOT/usr/bin/omni"
cat > "$PKGROOT/lib/systemd/user/omni-memory.service" <<'UNIT'
[Unit]
Description=Omni Memory HTTP service (7788)
After=default.target

[Service]
Type=simple
ExecStart=/opt/omni-memory/runtime/bin/node /opt/omni-memory/app/hosts/cli.mjs serve --port 7788
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
UNIT
cat > "$PKGROOT/DEBIAN/control" <<EOF
Package: omni-memory
Version: ${VERSION}
Section: utils
Priority: optional
Architecture: ${DEB_ARCH}
Maintainer: wangzhen110 <https://github.com/wangzhen110>
Description: Omni Memory local memory service
 Standalone build with a bundled Node runtime and the Omni Memory CLI,
 HTTP/MCP adapters. The systemd user unit is installed but not enabled.
EOF
DEB="$OUT/omni-memory_${VERSION}_${DEB_ARCH}.deb"
dpkg-deb --build --root-owner-group "$PKGROOT" "$DEB" >/dev/null
hash_file "$DEB" | tee "$DEB.sha256"
if command -v gpg >/dev/null 2>&1; then
  if ! gpg --list-secret-keys --with-colons 2>/dev/null | grep -q '^sec:'; then
    GNUPGHOME="$STAGE/gnupg"
    export GNUPGHOME
    mkdir -p "$GNUPGHOME"
    chmod 700 "$GNUPGHOME"
    gpg --batch --passphrase '' --quick-generate-key 'Omni Memory Build <build@omni-memory.invalid>' rsa2048 sign 0 >/dev/null 2>&1
  fi
  gpg --batch --yes --armor --detach-sign --output "$DEB.asc" "$DEB"
  gpg --armor --export 'Omni Memory Build' > "$DEB.asc.pub"
  GNUPGHOME="$STAGE/verify-gnupg"
  export GNUPGHOME
  mkdir -p "$GNUPGHOME"
  chmod 700 "$GNUPGHOME"
  gpg --batch --import "$DEB.asc.pub" >/dev/null 2>&1
  gpg --batch --verify "$DEB.asc" "$DEB" > "$DEB.verify.txt" 2>&1
fi
# Extract and smoke-test without installing into the host.
TESTROOT="$STAGE/verify"
mkdir -p "$TESTROOT"
dpkg-deb -x "$DEB" "$TESTROOT"
"$TESTROOT/opt/omni-memory/runtime/bin/node" "$TESTROOT/opt/omni-memory/app/hosts/cli.mjs" --version > "$TESTROOT/version.txt" 2>&1 || true
"$TESTROOT/opt/omni-memory/runtime/bin/node" "$TESTROOT/opt/omni-memory/app/hosts/cli.mjs" doctor --home "$TESTROOT/home" --json > "$TESTROOT/doctor.json" 2>&1 || true
echo "installer=$DEB"
echo "verify=$TESTROOT"

