#!/usr/bin/env bash
# SessionStart: ensure Node 24 for context-mode, persist PATH, run context-mode setup.
NODE_V=v24.22.3
CM_V=2.2.4
NODE_DIR="$HOME/.local/node24"

if command -v nvm >/dev/null 2>&1 || [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  . "${NVM_DIR:-$HOME/.nvm}/nvm.sh" 2>/dev/null
  nvm install 24 >/dev/null 2>&1 && nvm use 24 >/dev/null 2>&1
  NODE_BIN="$(dirname "$(nvm which 24 2>/dev/null)")"
fi

if [ -z "$NODE_BIN" ] || [ ! -x "$NODE_BIN/node" ]; then
  if [ ! -x "$NODE_DIR/bin/node" ]; then
    case "$(uname -m)" in aarch64|arm64) A=arm64 ;; *) A=x64 ;; esac
    mkdir -p "$NODE_DIR"
    curl -fsSL "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-$A.tar.xz" \
      | tar -xJ -C "$NODE_DIR" --strip-components=1 || true
  fi
  NODE_BIN="$NODE_DIR/bin"
fi

[ -x "$NODE_BIN/node" ] || exit 0
export PATH="$NODE_BIN:$PATH"
[ -n "$CLAUDE_ENV_FILE" ] && echo "export PATH=\"$NODE_BIN:\$PATH\"" >> "$CLAUDE_ENV_FILE"

[ -x "$NODE_BIN/context-mode" ] || npm install -g "context-mode@$CM_V" --silent >/dev/null 2>&1 || true
context-mode setup --agents claude-code --yes --no-input --quiet >/dev/null 2>&1 || true
exit 0
