# Antigravity Plugins

Plugins e customizações para o **Google Antigravity**.

## Plugins incluídos

### `token-monitor`
Painel interativo (MCP App) no painel lateral direito (`aux_pane`) do Antigravity para acompanhar o uso real de tokens com **0 tokens gastos no modelo** ao atualizar ou trocar períodos.

**Métricas exibidas:**
- **KPIs:** Input novo, Cache Hit %, Output e Total bruto (`Hoje`, `7d`, `30d`, `Tudo`).
- **Economia `context-mode`:** bytes/tokens retidos pelo sandbox SQLite FTS5 (`ctx_execute`, `ctx_batch`, `ctx_index`) e % de redução.
- **Consumo Diário (7 dias)** e **Consumo Mensal (12 meses)** em barras empilhadas.
- **Sessões mais pesadas** (com contagem de `/compact` e alerta de conversas longas).
- **Por modelo** e **Overhead fixo de plugins/regras**.

#### Instalação
```bash
cd token-monitor
bun install
bun run build
ln -sfn "$(pwd)" ~/.gemini/config/plugins/token-monitor
```

Depois, abra pelo menu **`+` → Token Monitor** no painel lateral direito ou peça ao agente para executar `open_token_monitor`.
