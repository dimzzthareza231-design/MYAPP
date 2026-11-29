#!/usr/bin/env bash
# SessionStart: Node v24.22.3, rtk v1.2.0, context-mode@2.2.4 (official claude-code setup), serena
mkdir -p "$HOME/.local/bin"
N24="$HOME/.local/node24"
if [ ! -x "$N24/bin/node" ] || ! "$N24/bin/node" -v | grep -q "^v24\."; then
  if [ -x /opt/node24/bin/node ]; then ln -sfn /opt/node24 "$N24"; else
    ARCH=$(uname -m); [ "$ARCH" = "x86_64" ] && NA=x64 || NA=arm64
    mkdir -p "$N24" && curl -fsSL "https://nodejs.org/dist/v24.22.3/node-v24.22.3-linux-${NA}.tar.xz" | tar -xJ --strip-components=1 -C "$N24" || true
  fi
fi
if [ ! -x "$HOME/.local/bin/rtk" ]; then ARCH=$(uname -m); [ "$ARCH" = "x86_64" ] && TARGET="x86_64-unknown-linux-musl" || TARGET="aarch64-unknown-linux-gnu"; curl -fsSL "https://github.com/rtk-ai/rtk/releases/download/v1.2.0/rtk-${TARGET}.tar.gz" | tar -xz -C "$HOME/.local/bin" || true; fi
[ -n "$CLAUDE_ENV_FILE" ] && echo "export PATH=\"$N24/bin:$HOME/.local/bin:\$PATH\"" >> "$CLAUDE_ENV_FILE"
export PATH="$N24/bin:$HOME/.local/bin:$PATH"
command -v rtk >/dev/null 2>&1 && rtk init -g </dev/null >/dev/null 2>&1 || true
[ -f "$N24/lib/node_modules/context-mode/hook.mjs" ] || npm install -g context-mode@2.2.4 --silent >/dev/null 2>&1 || true
grep -q "context-mode@context-mode" "$HOME/.claude/plugins/installed_plugins.json" 2>/dev/null || timeout 120 context-mode setup --agents claude-code --yes >/dev/null 2>&1 || true
[ -x "$HOME/.local/bin/serena" ] || uv tool install --quiet --from git+https://github.com/oraios/serena serena-agent >/dev/null 2>&1 || true
exit 0
