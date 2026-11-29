#!/usr/bin/env bash
# MCP launcher: find context-mode (install if missing), run it on Node >= 24.15. Logs to stderr only.
export PATH="$HOME/.local/bin:/opt/node24/bin:/opt/node22/bin:/usr/local/bin:$PATH"
NPM_BIN="$(npm prefix -g 2>/dev/null)/bin"
[ -d "$NPM_BIN" ] && export PATH="$PATH:$NPM_BIN"

node_ok() { "$1" -e 'const[a,b]=process.versions.node.split(".").map(Number);process.exit(a>24||(a===24&&b>=15)?0:1)' 2>/dev/null; }
NODE=""
for n in "$HOME/.local/node24/bin/node" $(which -a node 2>/dev/null) /opt/node2[4-9]*/bin/node "$HOME"/.nvm/versions/node/v2[4-9]*/bin/node /opt/nvm/versions/node/v2[4-9]*/bin/node; do
  [ -x "$n" ] && node_ok "$n" && { NODE="$n"; break; }
done
[ -n "$NODE" ] || { echo "context-mode needs Node >= 24.15; none found" >&2; exit 127; }
export PATH="$(dirname "$NODE"):$PATH"

BIN="$(command -v context-mode || true)"
if [ -z "$BIN" ]; then
  npm install -g context-mode@2.2.4 --silent >&2 || true
  hash -r; BIN="$(command -v context-mode || true)"
fi
[ -n "$BIN" ] || { echo "context-mode not installable" >&2; exit 127; }
exec "$NODE" "$(readlink -f "$BIN")" "$@"
