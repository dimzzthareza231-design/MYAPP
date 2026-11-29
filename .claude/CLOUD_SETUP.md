# Cloud Environment Setup Script (pre-install)

`.mcp.json` runs `serena` via `uvx` and `context-mode` via `npx -y context-mode@2.2.4`,
so startup works without global binaries. To avoid first-run download delay, add this
to the cloud Environment Setup Script (claude.ai → environment settings):

```bash
mkdir -p "$HOME/.local/bin"
ARCH=$(uname -m); [ "$ARCH" = x86_64 ] && T=x86_64-unknown-linux-musl || T=aarch64-unknown-linux-gnu
curl -fsSL "https://github.com/rtk-ai/rtk/releases/download/v1.2.0/rtk-$T.tar.gz" | tar -xz -C "$HOME/.local/bin" || true
npm install -g context-mode@2.2.4 || true
uvx --from git+https://github.com/oraios/serena serena --help >/dev/null 2>&1 || true
```

`SessionStart` hook still installs `rtk` if missing and runs `rtk init -g`.
