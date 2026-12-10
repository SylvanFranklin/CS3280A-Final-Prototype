#!/bin/bash
# Share SmartData and Qwen4 on the tailnet from this Mac ("mbp").
#   https://mbp.tailb2728e.ts.net/     the website (python static server on 127.0.0.1:8090)
#   https://mbp.tailb2728e.ts.net/v1   oMLX, OpenAI-compatible (127.0.0.1:8000)
# Tailnet only: nothing is public. Run once; launchd and tailscale keep it after restarts.
set -euo pipefail
cd "$(dirname "$0")"
PLIST=~/Library/LaunchAgents/com.sylvan.smartdata-web.plist
cp com.sylvan.smartdata-web.plist "$PLIST"
launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
# oMLX runs as a brew service (sh.brew.omlx) on 127.0.0.1:8000 and starts at login.
brew services start omlx >/dev/null 2>&1 || true
tailscale serve --bg --set-path / http://127.0.0.1:8090
tailscale serve --bg --set-path /v1 http://127.0.0.1:8000/v1
tailscale serve status
