#!/usr/bin/env bash
set -euo pipefail

REPO="albinomn/antigravity-plugins"
URL="https://github.com/${REPO}/releases/latest/download/token-monitor-linux-x64.tar.gz"
TARGET="${HOME}/.gemini/config/plugins/token-monitor"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

echo "Baixando Token Monitor para Linux..."
curl -fsSL "${URL}" -o "${TMP_DIR}/token-monitor.tar.gz"

rm -rf "${TARGET}"
mkdir -p "${TARGET}"
tar -xzf "${TMP_DIR}/token-monitor.tar.gz" -C "${TARGET}"

chmod +x "${TARGET}/bin/token-monitor-mcp" "${TARGET}/bin/token-monitor-mcp.bin"

cat > "${TARGET}/mcp_config.json" <<EOF
{
  "mcpServers": {
    "token-monitor": {
      "command": "${TARGET}/bin/token-monitor-mcp.bin",
      "args": []
    }
  }
}
EOF

echo ""
echo "Token Monitor instalado com sucesso em:"
echo "  ${TARGET}"
echo ""
echo "Como abrir no Antigravity:"
echo "  1. Clique no botao '+' no topo do painel lateral direito e escolha 'Token Monitor', ou"
echo "  2. Peca no chat: \"abra o Token Monitor\""
