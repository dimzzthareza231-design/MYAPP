#!/usr/bin/env bash
# MCP launcher: find serena (install if missing), then exec. Logs go to stderr only.
export PATH="$HOME/.local/bin:$HOME/.cargo/bin:/usr/local/bin:$PATH"
BIN="$(command -v serena || true)"
if [ -z "$BIN" ]; then
  command -v uv >/dev/null 2>&1 || curl -LsSf https://astral.sh/uv/install.sh | sh >&2
  uv tool install --quiet --from git+https://github.com/oraios/serena serena-agent >&2 || true
  BIN="$(command -v serena || true)"
fi
[ -n "$BIN" ] || { echo "serena not installable" >&2; exit 127; }
exec "$BIN" "$@"
