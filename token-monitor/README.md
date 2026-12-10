# Token Monitor (Plugin para Google Antigravity)

Painel interativo no **painel lateral direito** (`aux_pane`) do **Google Antigravity** para acompanhar em tempo real o uso de tokens, taxa de *cache hit*, sessões mais pesadas, overhead de plugins e economia gerada pelo `context-mode`.

> **Custo zero para usar:** trocar períodos (`Hoje` / `7d` / `30d` / `Tudo`) ou atualizar (`↻`) dentro do painel chama uma tool `app`-only direto no servidor local, consumindo **0 tokens do modelo**.

## O que o painel mostra

- **KPIs:** Input novo, Cache Hit %, Output e Total bruto (`Hoje`, `7d`, `30d`, `Tudo`).
- **Economia `context-mode`:** bytes e tokens retidos pelo sandbox SQLite FTS5 (`ctx_execute`, `ctx_batch`, `ctx_index`) e `%` de redução.
- **Consumo Diário (últimos 7 dias):** gráfico em barras empilhadas (*Cache Read*, *Input Novo*, *Output*).
- **Consumo Mensal (últimos 12 meses):** evolução mensal consolidada dos últimos 12 meses.
- **Sessões mais pesadas:** ranking com nº de turnos, contagem de `/compact` e alerta de sessões longas.
- **Por modelo** e **Overhead fixo de plugins**.

---

## Instalação rápida (sem precisar instalar Bun ou Node)

Os binários pré-compilados para **Linux x64** e **Windows x64** são publicados automaticamente em:
👉 **[Releases (versão mais recente)](https://github.com/albinomn/antigravity-plugins/releases/latest)**

---

### Windows (10 / 11 — x64)

#### Opção 1: 1 comando no PowerShell *(Recomendado)*
Abra o **PowerShell** e execute:

```powershell
irm https://raw.githubusercontent.com/albinomn/antigravity-plugins/main/token-monitor/install.ps1 | iex
```

Esse comando baixa o último release, extrai automaticamente na pasta correta (`%USERPROFILE%\.gemini\config\plugins\token-monitor`) e configura o `mcp_config.json` apontando para o `.exe`.

#### Opção 2: Download manual + duplo clique
1. Baixe **[`token-monitor-windows-x64.zip`](https://github.com/albinomn/antigravity-plugins/releases/latest/download/token-monitor-windows-x64.zip)**
2. Extraia o arquivo `.zip` em qualquer pasta temporária
3. Dê duplo clique em **`instalar.bat`** — ele copia os arquivos para `%USERPROFILE%\.gemini\config\plugins\token-monitor` e gera o `mcp_config.json` automaticamente.

---

### Linux (x64)

#### Opção 1: 1 comando no terminal *(Recomendado)*
```bash
curl -fsSL https://raw.githubusercontent.com/albinomn/antigravity-plugins/main/token-monitor/install.sh | bash
```

Esse comando baixa o último release, extrai em `~/.gemini/config/plugins/token-monitor`, aplica `chmod +x` e configura o `mcp_config.json`.

#### Opção 2: Download manual
```bash
mkdir -p ~/.gemini/config/plugins/token-monitor
curl -fsSL https://github.com/albinomn/antigravity-plugins/releases/latest/download/token-monitor-linux-x64.tar.gz \
  | tar -xz -C ~/.gemini/config/plugins/token-monitor
chmod +x ~/.gemini/config/plugins/token-monitor/bin/token-monitor-mcp*
```

---

## Como abrir no Antigravity

O Antigravity detecta o plugin automaticamente na pasta `~/.gemini/config/plugins/token-monitor` (`%USERPROFILE%\.gemini\config\plugins\token-monitor` no Windows):

1. Clique no botão **`+`** no topo do **painel lateral direito** e selecione **Token Monitor**, **ou**
2. Peça no chat do Antigravity: `abra o Token Monitor`.

---

## Compilar do código-fonte (Desenvolvedores)

Requer [Bun](https://bun.sh):

```bash
git clone https://github.com/albinomn/antigravity-plugins.git
cd antigravity-plugins/token-monitor
bun install
bun run build
bun run check
```

No Linux/macOS, crie o symlink na pasta de plugins:
```bash
mkdir -p ~/.gemini/config/plugins
ln -sfn "$(pwd)" ~/.gemini/config/plugins/token-monitor
```

---

## Desinstalar

- **Linux:** `rm -rf ~/.gemini/config/plugins/token-monitor`
- **Windows (PowerShell):** `Remove-Item -Recurse -Force "$env:USERPROFILE\.gemini\config\plugins\token-monitor"`
