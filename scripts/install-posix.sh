#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
#
# POSIX installer for Linux (systemd --user) and macOS (launchd).
# This is a service installer, not a signed .pkg/.dmg. Windows uses
# scripts/install.mjs + the content-addressed .exe launcher.
#
#   bash scripts/install-posix.sh                 # dry-run
#   bash scripts/install-posix.sh --apply --start
#   bash scripts/install-posix.sh --port 7790 --apply --start

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${OMNI_PORT:-7788}"
BIND="${OMNI_BIND:-127.0.0.1}"
OMNI_DATA="${OMNI_HOME:-$HOME/.dsh}"
APPLY=0
START=0

while [ $# -gt 0 ]; do
  case "$1" in
    --apply) APPLY=1 ;;
    --start) START=1 ;;
    --port) PORT="$2"; shift ;;
    --bind) BIND="$2"; shift ;;
    --home) OMNI_DATA="$2"; shift ;;
    -h|--help)
      sed -n '2,14p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

command -v node >/dev/null || { echo "node not found; install Node 22.13+ first" >&2; exit 1; }
NODE="$(command -v node)"
"$NODE" -e 'const [a,b]=process.versions.node.split(".").map(Number); if(!(a>22||(a===22&&b>=13))){console.error("Node "+process.versions.node+" < 22.13");process.exit(1)}'
mkdir -p "$OMNI_DATA"

if [ "$(uname -s)" = "Linux" ]; then
  UNIT_DIR="$HOME/.config/systemd/user"
  UNIT="$UNIT_DIR/omni-memory.service"
  CONTENT="[Unit]
Description=Omni Memory HTTP/MCP server (port $PORT)
After=network.target

[Service]
Type=simple
WorkingDirectory=$ROOT
Environment=OMNI_HOME=$OMNI_DATA
ExecStart=$NODE $ROOT/hosts/cli.mjs serve --port $PORT --bind $BIND
Restart=on-failure
RestartSec=5
StandardOutput=append:$OMNI_DATA/omni-serve-$PORT.log
StandardError=append:$OMNI_DATA/omni-serve-$PORT.err.log

[Install]
WantedBy=default.target
"
  if [ "$APPLY" = 1 ]; then
    mkdir -p "$UNIT_DIR"
    printf '%s' "$CONTENT" > "$UNIT"
    systemctl --user daemon-reload
    if [ "$START" = 1 ]; then systemctl --user enable --now omni-memory.service; fi
    echo "installed $UNIT"
  else
    printf '%s\n' "$CONTENT"
  fi
elif [ "$(uname -s)" = "Darwin" ]; then
  LABEL="com.omni.memory"
  PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
  CONTENT="<?xml version=\"1.0\" encoding=\"UTF-8\"?>
<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">
<plist version=\"1.0\"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array>
    <string>$NODE</string><string>$ROOT/hosts/cli.mjs</string><string>serve</string>
    <string>--port</string><string>$PORT</string><string>--bind</string><string>$BIND</string>
  </array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>EnvironmentVariables</key><dict><key>OMNI_HOME</key><string>$OMNI_DATA</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$OMNI_DATA/omni-serve-$PORT.log</string>
  <key>StandardErrorPath</key><string>$OMNI_DATA/omni-serve-$PORT.err.log</string>
</dict></plist>
"
  if [ "$APPLY" = 1 ]; then
    mkdir -p "$(dirname "$PLIST")"
    printf '%s' "$CONTENT" > "$PLIST"
    if [ "$START" = 1 ]; then launchctl unload "$PLIST" 2>/dev/null || true; launchctl load "$PLIST"; fi
    echo "installed $PLIST"
  else
    printf '%s\n' "$CONTENT"
  fi
else
  echo "unsupported platform: $(uname -s); use the Windows installer on win32" >&2
  exit 1
fi

if [ "$APPLY" = 1 ]; then
  echo "data: $OMNI_DATA"
  echo "health: http://$BIND:$PORT/health"
  echo "note: the HTTP adapter stays loopback-only; remote access needs scripts/http-gateway.mjs"
fi
