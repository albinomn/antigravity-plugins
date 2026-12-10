import { App, applyDocumentTheme, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";
import type { TokenReport } from "../collector.ts";

const root = document.getElementById("app")!;

let currentDays = 7;
let currentReport: TokenReport | null = null;
let loading = false;
let errorText: string | null = null;
let gotInitialResult = false;

const app = new App({ name: "Token Monitor", version: "0.1.0" }, {});

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

function fmtBytes(b: number): string {
  if (b >= 1_048_576) return `${(b / 1_048_576).toFixed(2)} MB`;
  if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${b} B`;
}

const PT_MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

interface ChartBucket {
  label: string;
  titlePrefix: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  calls: number;
}

function formatDayLabel(dateStr: string): string {
  const parts = dateStr.split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dateStr;
}

function formatMonthLabel(monthStr: string): string {
  const parts = monthStr.split("-");
  const idx = Number(parts[1]) - 1;
  return idx >= 0 && idx < 12 ? PT_MONTHS[idx]! : monthStr;
}

function formatMonthTitle(monthStr: string): string {
  const parts = monthStr.split("-");
  return parts.length === 2 ? `${parts[1]}/${parts[0]}` : monthStr;
}

function renderStackedChart(buckets: ChartBucket[], emptyMsg: string, ariaLabel: string): string {
  if (buckets.length === 0) {
    return `<div class="empty">${esc(emptyMsg)}</div>`;
  }

  const width = 320;
  const height = 104;
  const padBottom = 18;
  const plotH = height - padBottom - 6;
  const maxVal = Math.max(
    1,
    ...buckets.map((b) => b.inputTokens + b.cacheReadTokens + b.outputTokens),
  );
  const slotW = width / buckets.length;
  const barW = Math.max(8, Math.min(24, slotW * 0.66));

  const bars = buckets
    .map((b, i) => {
      const total = b.inputTokens + b.cacheReadTokens + b.outputTokens;
      const totalH = (total / maxVal) * plotH;
      const cacheH = (b.cacheReadTokens / maxVal) * plotH;
      const inputH = (b.inputTokens / maxVal) * plotH;
      const outH = Math.max(0, totalH - cacheH - inputH);

      const x = i * slotW + (slotW - barW) / 2;
      const yOut = 6 + plotH - totalH;
      const yInp = yOut + outH;
      const yCache = yInp + inputH;
      const title = `${b.titlePrefix}: Total ${fmtNum(total)} | Cache ${fmtNum(b.cacheReadTokens)} | Input ${fmtNum(b.inputTokens)} | Out ${fmtNum(b.outputTokens)} (${b.calls} calls)`;

      return `<g>
        <title>${esc(title)}</title>
        ${cacheH > 0 ? `<rect x="${x.toFixed(1)}" y="${yCache.toFixed(1)}" width="${barW.toFixed(1)}" height="${cacheH.toFixed(1)}" rx="1.5" fill="#3b82f6" opacity="0.85"/>` : ""}
        ${inputH > 0 ? `<rect x="${x.toFixed(1)}" y="${yInp.toFixed(1)}" width="${barW.toFixed(1)}" height="${inputH.toFixed(1)}" fill="#f59e0b" opacity="0.9"/>` : ""}
        ${outH > 0 ? `<rect x="${x.toFixed(1)}" y="${yOut.toFixed(1)}" width="${barW.toFixed(1)}" height="${outH.toFixed(1)}" fill="#10b981" opacity="0.9"/>` : ""}
        <text x="${(x + barW / 2).toFixed(1)}" y="${height - 4}" text-anchor="middle" font-size="8" fill="currentColor" opacity="0.7">${esc(b.label)}</text>
      </g>`;
    })
    .join("");

  return `
    <div class="chart-wrap">
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="104" role="img" aria-label="${esc(ariaLabel)}">
        <line x1="0" y1="${6 + plotH}" x2="${width}" y2="${6 + plotH}" stroke="currentColor" stroke-opacity="0.18" />
        ${bars}
      </svg>
    </div>
    <div class="legend">
      <span><i class="dot" style="background:#3b82f6"></i>Cache Read</span>
      <span><i class="dot" style="background:#f59e0b"></i>Input Novo</span>
      <span><i class="dot" style="background:#10b981"></i>Output</span>
    </div>
  `;
}

function renderDailyChart(report: TokenReport): string {
  const buckets: ChartBucket[] = report.daily.slice(-7).map((d) => ({
    label: formatDayLabel(d.date),
    titlePrefix: formatDayLabel(d.date),
    inputTokens: d.inputTokens,
    cacheReadTokens: d.cacheReadTokens,
    outputTokens: d.outputTokens,
    calls: d.calls,
  }));
  return renderStackedChart(buckets, "Sem dados nos últimos 7 dias.", "Consumo diário (7 dias)");
}

function renderMonthlyChart(report: TokenReport): string {
  const buckets: ChartBucket[] = (report.monthly ?? []).slice(-12).map((m) => ({
    label: formatMonthLabel(m.month),
    titlePrefix: formatMonthTitle(m.month),
    inputTokens: m.inputTokens,
    cacheReadTokens: m.cacheReadTokens,
    outputTokens: m.outputTokens,
    calls: m.calls,
  }));
  return renderStackedChart(buckets, "Sem dados nos últimos 12 meses.", "Consumo mensal (12 meses)");
}

function renderContextMode(report: TokenReport): string {
  const cm = report.contextMode;
  if (cm.status === "no_data") {
    return `
      <div class="card cm-card">
        <div class="card-head">
          <span class="card-title">Economia context-mode</span>
          <span class="badge badge-muted">Pronto</span>
        </div>
        <div class="cm-meta">
          Nenhuma chamada registrada ainda — o contador atualiza automaticamente ao usar <code>ctx_execute</code> / <code>ctx_batch</code> / <code>ctx_index</code>.
        </div>
      </div>
    `;
  }

  const toolRows = cm.tools
    .slice(0, 4)
    .map(
      (t) => `
      <div class="row">
        <div class="row-main">
          <div class="row-title"><code>${esc(t.tool)}</code></div>
          <div class="row-sub">${t.calls} chamadas · ${fmtBytes(t.producedBytes)} → ${fmtBytes(t.returnedBytes)}</div>
        </div>
        <div class="row-val" style="color:var(--green)">-~${fmtNum(t.savedTokensEst)} tok</div>
      </div>
    `,
    )
    .join("");

  return `
    <div class="card cm-card">
      <div class="card-head">
        <span class="card-title">Economia context-mode</span>
        <span class="badge badge-green">-${cm.reductionPct}%</span>
      </div>
      <div class="cm-hero">
        <span class="cm-big">~${fmtNum(cm.savedTokensEst)} tok poupados</span>
        <span class="row-sub">${fmtBytes(cm.savedBytes)} retidos · ${cm.totalCalls} calls</span>
      </div>
      ${cm.allTimeSavedBytes > cm.savedBytes ? `<div class="cm-meta">Acumulado geral: ~${fmtNum(cm.allTimeSavedTokensEst)} tok (${fmtBytes(cm.allTimeSavedBytes)} em ${cm.allTimeCalls} calls)</div>` : ""}
      ${toolRows ? `<div class="list" style="margin-top:8px">${toolRows}</div>` : ""}
    </div>
  `;
}

function render(): void {
  const periods = [
    { days: 1, label: "Hoje" },
    { days: 7, label: "7d" },
    { days: 30, label: "30d" },
    { days: 0, label: "Tudo" },
  ];

  const topbar = `
    <div class="topbar">
      <div class="title-group">
        <span class="title">Token Monitor</span>
        <span class="zero-pill" title="Atualizações no painel não gastam tokens do modelo">0 tok</span>
      </div>
      <div class="controls">
        <div class="seg">
          ${periods
            .map(
              (p) =>
                `<button data-days="${p.days}" class="${currentDays === p.days ? "active" : ""}">${p.label}</button>`,
            )
            .join("")}
        </div>
        <button id="refreshBtn" class="refresh-btn" ${loading ? "disabled" : ""} title="Atualizar métricas">
          ${loading ? "…" : "↻"}
        </button>
      </div>
    </div>
  `;

  if (errorText) {
    root.innerHTML = `${topbar}<div class="error-box">Erro ao carregar métricas: ${esc(errorText)}</div>`;
    bindEvents();
    return;
  }

  if (!currentReport) {
    root.innerHTML = `${topbar}<div class="card"><div class="empty">Coletando métricas locais...</div></div>`;
    bindEvents();
    return;
  }

  const r = currentReport;
  const t = r.totals;

  const sessionsHtml =
    r.sessions.length === 0
      ? `<div class="empty">Nenhuma sessão encontrada neste período.</div>`
      : r.sessions
          .slice(0, 6)
          .map(
            (s) => `
          <div class="row">
            <div class="row-main">
              <div class="row-title" title="${esc(s.title)}">${esc(s.title)}</div>
              <div class="row-sub">
                ${s.userTurns} turnos · ${s.checkpoints} /compact · hooks ${fmtBytes(s.systemMsgBytes)}
                ${s.needsCompact ? ` · <span class="badge badge-amber">Longo</span>` : ""}
              </div>
            </div>
            <div class="row-val">
              <div>${fmtNum(s.totalTokens)}</div>
              <div class="row-sub">in ${fmtNum(s.inputTokens)}</div>
            </div>
          </div>
        `,
          )
          .join("");

  const modelsHtml =
    r.models.length === 0
      ? `<div class="empty">Sem chamadas no período.</div>`
      : r.models
          .slice(0, 5)
          .map(
            (m) => `
          <div class="row">
            <div class="row-main">
              <div class="row-title">${esc(m.model)}</div>
              <div class="row-sub">${m.calls} calls · out ${fmtNum(m.outputTokens)}</div>
            </div>
            <div class="row-val">
              <div>${fmtNum(m.totalTokens)}</div>
              <div class="row-sub">in ${fmtNum(m.inputTokens)}</div>
            </div>
          </div>
        `,
          )
          .join("");

  const pluginsHtml = r.pluginOverhead.topPlugins
    .slice(0, 6)
    .map(
      (p) => `
      <div class="row">
        <div class="row-main">
          <div class="row-title">${esc(p.name)}</div>
          <div class="row-sub">${p.skills} skills · rules ${fmtNum(p.alwaysOnRuleTokens)} tok</div>
        </div>
        <div class="row-val">~${fmtNum(p.totalTokens)} tok</div>
      </div>
    `,
    )
    .join("");

  const timeStr = new Date(r.generatedAt).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  root.innerHTML = `
    ${topbar}

    <div class="kpi-grid">
      <div class="card">
        <div class="kpi-label">Input Novo</div>
        <div class="kpi-value">${fmtNum(t.inputTokens)}</div>
        <div class="kpi-sub">${t.callsCount} chamadas ao modelo</div>
      </div>
      <div class="card">
        <div class="kpi-label">Cache Hit</div>
        <div class="kpi-value" style="color:var(--green)">${t.cacheHitPct}%</div>
        <div class="kpi-sub">${fmtNum(t.cacheReadTokens)} lidos do cache</div>
      </div>
      <div class="card">
        <div class="kpi-label">Output</div>
        <div class="kpi-value">${fmtNum(t.outputTokens)}</div>
        <div class="kpi-sub">resposta + raciocínio</div>
      </div>
      <div class="card">
        <div class="kpi-label">Total Bruto</div>
        <div class="kpi-value">${fmtNum(t.totalTokens)}</div>
        <div class="kpi-sub">input + cache + output</div>
      </div>
    </div>

    ${renderContextMode(r)}

    <div class="card">
      <div class="card-head">
        <span class="card-title">Consumo Diário</span>
        <span class="row-sub">últimos 7 dias</span>
      </div>
      ${renderDailyChart(r)}
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-title">Consumo Mensal</span>
        <span class="row-sub">últimos 12 meses</span>
      </div>
      ${renderMonthlyChart(r)}
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-title">Sessões Mais Pesadas</span>
        <span class="row-sub">top ${Math.min(6, r.sessions.length)}</span>
      </div>
      <div class="list">${sessionsHtml}</div>
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-title">Por Modelo</span>
      </div>
      <div class="list">${modelsHtml}</div>
    </div>

    <div class="card">
      <div class="card-head">
        <span class="card-title">Overhead Fixo (Plugins)</span>
        <span class="badge badge-muted">~${fmtNum(r.pluginOverhead.estimatedFixedTokensPerCall)} tok/call</span>
      </div>
      <div class="list">${pluginsHtml || `<div class="empty">Nenhum plugin encontrado.</div>`}</div>
    </div>

    <div class="footer">Atualizado às ${esc(timeStr)} · Leituras diretas via app-only (0 tokens LLM)</div>
  `;

  bindEvents();
}

async function fetchStats(days: number): Promise<void> {
  currentDays = days;
  loading = true;
  errorText = null;
  render();

  try {
    const res = await app.callServerTool({
      name: "get_token_stats",
      arguments: { days },
    });
    if (res.isError) {
      const msg = res.content?.find((c) => c.type === "text");
      throw new Error(msg && "text" in msg ? String(msg.text) : "Tool error");
    }
    if (res.structuredContent) {
      currentReport = res.structuredContent as unknown as TokenReport;
    }
  } catch (err) {
    errorText = err instanceof Error ? err.message : String(err);
  } finally {
    loading = false;
    render();
  }
}

function bindEvents(): void {
  const refresh = document.getElementById("refreshBtn");
  if (refresh) {
    refresh.addEventListener("click", () => {
      void fetchStats(currentDays);
    });
  }
  root.querySelectorAll<HTMLButtonElement>("button[data-days]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const days = Number(btn.dataset.days ?? "7");
      void fetchStats(days);
    });
  });
}

// Register handlers BEFORE connect()
app.ontoolinput = ({ arguments: args }) => {
  if (args && typeof args === "object" && "days" in args && args.days !== undefined) {
    const d = Number(args.days);
    if (Number.isFinite(d) && d >= 0) currentDays = d;
  }
  loading = true;
  render();
};

app.ontoolresult = (result) => {
  gotInitialResult = true;
  loading = false;
  errorText = null;
  if (result.structuredContent) {
    currentReport = result.structuredContent as unknown as TokenReport;
    currentDays = currentReport.days ?? currentDays;
  }
  render();
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function main(): Promise<void> {
  render();
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

  setTimeout(() => {
    if (!gotInitialResult && !currentReport) {
      void fetchStats(currentDays);
    }
  }, 300);
}

void main();
