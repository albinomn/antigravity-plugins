import { Database } from "bun:sqlite";
import { existsSync, readdirSync, readFileSync, statSync, type Dirent } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface TokenTotals {
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheHitPct: number;
  callsCount: number;
}

export interface DailySeriesPoint {
  date: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  calls: number;
}

export interface MonthlySeriesPoint {
  month: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  calls: number;
}

export interface ModelBreakdown {
  model: string;
  calls: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface SessionSummaryRow {
  id: string;
  title: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  userTurns: number;
  checkpoints: number;
  systemMsgBytes: number;
  toolCalls: number;
  needsCompact: boolean;
  lastActiveAt: string | null;
}

export interface ContextModeToolStat {
  tool: string;
  calls: number;
  producedBytes: number;
  returnedBytes: number;
  savedBytes: number;
  savedTokensEst: number;
}

export interface ContextModeStats {
  status: "ok" | "no_data";
  dbCount: number;
  totalCalls: number;
  producedBytes: number;
  returnedBytes: number;
  savedBytes: number;
  savedTokensEst: number;
  reductionPct: number;
  allTimeSavedBytes: number;
  allTimeSavedTokensEst: number;
  allTimeCalls: number;
  tools: ContextModeToolStat[];
}

export interface PluginOverheadRow {
  name: string;
  skills: number;
  agents: number;
  alwaysOnRuleTokens: number;
  totalTokens: number;
}

export interface PluginOverheadSummary {
  pluginCount: number;
  estimatedFixedTokensPerCall: number;
  alwaysOnRuleTokens: number;
  topPlugins: PluginOverheadRow[];
}

export interface TokenReport {
  generatedAt: string;
  days: number;
  totals: TokenTotals;
  daily: DailySeriesPoint[];
  monthly: MonthlySeriesPoint[];
  models: ModelBreakdown[];
  sessions: SessionSummaryRow[];
  contextMode: ContextModeStats;
  pluginOverhead: PluginOverheadSummary;
}

export interface CollectorOptions {
  days?: number;
  brainDir?: string;
  summariesDbPath?: string;
  contextModeDir?: string;
  pluginsDir?: string;
  now?: Date;
}

function getCutoffMs(days: number, now: Date): number | null {
  if (days <= 0) return null;
  if (days === 1) {
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    return startOfToday.getTime();
  }
  return now.getTime() - days * 86_400_000;
}

function localDateKey(isoOrMs: string | number): string {
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return "unknown";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function localMonthKey(isoOrMs: string | number): string {
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return "unknown";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function buildLast7DayKeys(now: Date): { keys: string[]; cutoffMs: number } {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 6);
  const keys: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    keys.push(localDateKey(d.getTime()));
  }
  return { keys, cutoffMs: start.getTime() };
}

function buildLast12MonthKeys(now: Date): { keys: string[]; cutoffMs: number } {
  const start = new Date(now.getFullYear(), now.getMonth() - 11, 1, 0, 0, 0, 0);
  const keys: string[] = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
    keys.push(localMonthKey(d.getTime()));
  }
  return { keys, cutoffMs: start.getTime() };
}

function loadSessionTitles(summariesDbPath: string): Map<string, string> {
  const titles = new Map<string, string>();
  if (!existsSync(summariesDbPath)) return titles;
  let db: Database | null = null;
  try {
    db = new Database(summariesDbPath, { readonly: true });
    const rows = db
      .query("SELECT conversation_id, title FROM conversation_summaries WHERE title IS NOT NULL AND title <> ''")
      .all() as Array<{ conversation_id: string; title: string }>;
    for (const row of rows) {
      titles.set(row.conversation_id, row.title);
    }
  } catch {
    // Ignore locked/missing DB; fallback to short session IDs
  } finally {
    db?.close();
  }
  return titles;
}

interface ParsedTranscript {
  id: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  callsCount: number;
  userTurns: number;
  checkpoints: number;
  systemMsgBytes: number;
  toolCalls: number;
  lastActiveAt: string | null;
}

function parseTranscriptFile(
  sessionId: string,
  filePath: string,
  cutoffMs: number | null,
  sevenDaysCutoffMs: number,
  twelveMonthsCutoffMs: number,
  dailyMap: Map<string, DailySeriesPoint>,
  monthlyMap: Map<string, MonthlySeriesPoint>,
  modelMap: Map<string, ModelBreakdown>,
): ParsedTranscript | null {
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch {
    return null;
  }

  let inputTokens = 0;
  let cacheReadTokens = 0;
  let outputTokens = 0;
  let callsCount = 0;
  let userTurns = 0;
  let checkpoints = 0;
  let systemMsgBytes = 0;
  let toolCalls = 0;
  let lastActiveAt: string | null = null;

  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }

    const createdAt = typeof obj.created_at === "string" ? obj.created_at : null;
    const tsMs = createdAt ? Date.parse(createdAt) : Number.NaN;
    const inPeriod = cutoffMs === null || !Number.isFinite(tsMs) || tsMs >= cutoffMs;

    if (inPeriod && createdAt && (!lastActiveAt || createdAt > lastActiveAt)) {
      lastActiveAt = createdAt;
    }

    const type = obj.type;
    if (type === "USER_INPUT") {
      if (inPeriod) userTurns += 1;
      continue;
    }
    if (type === "CHECKPOINT") {
      if (inPeriod) checkpoints += 1;
      continue;
    }
    if (type === "SYSTEM_MESSAGE") {
      if (inPeriod) systemMsgBytes += Buffer.byteLength(line, "utf8");
      continue;
    }
    if (type !== "PLANNER_RESPONSE") continue;

    const inp = Number(obj.input_tokens ?? 0);
    const cache = Number(obj.cache_read_tokens ?? 0);
    const out = Number(obj.output_tokens ?? 0);
    if (inPeriod && Array.isArray(obj.tool_calls)) {
      toolCalls += obj.tool_calls.length;
    }

    if (!Number.isFinite(inp) && !Number.isFinite(cache) && !Number.isFinite(out)) {
      continue;
    }

    const safeInp = Number.isFinite(inp) ? Math.max(0, inp) : 0;
    const safeCache = Number.isFinite(cache) ? Math.max(0, cache) : 0;
    const safeOut = Number.isFinite(out) ? Math.max(0, out) : 0;
    if (safeInp === 0 && safeCache === 0 && safeOut === 0) continue;

    if (Number.isFinite(tsMs) && tsMs >= sevenDaysCutoffMs && createdAt) {
      const dayKey = localDateKey(createdAt);
      const daily = dailyMap.get(dayKey);
      if (daily) {
        daily.inputTokens += safeInp;
        daily.cacheReadTokens += safeCache;
        daily.outputTokens += safeOut;
        daily.calls += 1;
      }
    }

    if (Number.isFinite(tsMs) && tsMs >= twelveMonthsCutoffMs && createdAt) {
      const monthKey = localMonthKey(createdAt);
      const monthly = monthlyMap.get(monthKey);
      if (monthly) {
        monthly.inputTokens += safeInp;
        monthly.cacheReadTokens += safeCache;
        monthly.outputTokens += safeOut;
        monthly.calls += 1;
      }
    }

    if (!inPeriod) continue;

    inputTokens += safeInp;
    cacheReadTokens += safeCache;
    outputTokens += safeOut;
    callsCount += 1;

    const modelName = typeof obj.model === "string" && obj.model ? obj.model : "unknown";
    const modelRow = modelMap.get(modelName) ?? {
      model: modelName,
      calls: 0,
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    };
    modelRow.calls += 1;
    modelRow.inputTokens += safeInp;
    modelRow.cacheReadTokens += safeCache;
    modelRow.outputTokens += safeOut;
    modelRow.totalTokens += safeInp + safeCache + safeOut;
    modelMap.set(modelName, modelRow);
  }

  if (callsCount === 0 && userTurns === 0 && systemMsgBytes === 0) {
    return null;
  }

  return {
    id: sessionId,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    callsCount,
    userTurns,
    checkpoints,
    systemMsgBytes,
    toolCalls,
    lastActiveAt,
  };
}

function findSqliteFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  const walk = (current: string) => {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && /\.(db|sqlite|sqlite3)$/i.test(entry.name)) {
        results.push(full);
      }
    }
  };
  walk(dir);
  return results;
}

export function collectContextModeStats(contextModeDir: string, cutoffMs: number | null): ContextModeStats {
  const dbs = findSqliteFiles(contextModeDir);
  const toolMap = new Map<string, ContextModeToolStat>();
  let dbCount = 0;
  let producedBytes = 0;
  let returnedBytes = 0;
  let totalCalls = 0;
  let allTimeProduced = 0;
  let allTimeReturned = 0;
  let allTimeCalls = 0;

  for (const dbPath of dbs) {
    let db: Database | null = null;
    try {
      db = new Database(dbPath, { readonly: true });
      const cols = db.query("PRAGMA table_info(events)").all() as Array<{ name: string }>;
      const colNames = new Set(cols.map((c) => c.name));
      if (!colNames.has("sandbox_bytes") || !colNames.has("returned_bytes") || !colNames.has("tool")) {
        continue;
      }
      dbCount += 1;

      const allRow = db
        .query(
          "SELECT COUNT(*) AS calls, COALESCE(SUM(sandbox_bytes), 0) AS produced, COALESCE(SUM(returned_bytes), 0) AS returned FROM events WHERE tool IS NOT NULL AND kind <> 'cost' AND tool <> 'ctx_stats'",
        )
        .get() as { calls: number; produced: number; returned: number } | null;

      if (allRow) {
        allTimeCalls += Number(allRow.calls ?? 0);
        allTimeProduced += Number(allRow.produced ?? 0);
        allTimeReturned += Number(allRow.returned ?? 0);
      }

      const sql =
        cutoffMs !== null
          ? "SELECT tool, COUNT(*) AS calls, COALESCE(SUM(sandbox_bytes), 0) AS produced, COALESCE(SUM(returned_bytes), 0) AS returned FROM events WHERE tool IS NOT NULL AND kind <> 'cost' AND tool <> 'ctx_stats' AND created_at >= ?1 GROUP BY tool"
          : "SELECT tool, COUNT(*) AS calls, COALESCE(SUM(sandbox_bytes), 0) AS produced, COALESCE(SUM(returned_bytes), 0) AS returned FROM events WHERE tool IS NOT NULL AND kind <> 'cost' AND tool <> 'ctx_stats' GROUP BY tool";

      const rows = (cutoffMs !== null ? db.query(sql).all(cutoffMs) : db.query(sql).all()) as Array<{
        tool: string;
        calls: number;
        produced: number;
        returned: number;
      }>;

      for (const r of rows) {
        const c = Number(r.calls ?? 0);
        const p = Number(r.produced ?? 0);
        const ret = Number(r.returned ?? 0);
        const saved = Math.max(0, p - ret);
        totalCalls += c;
        producedBytes += p;
        returnedBytes += ret;

        const existing = toolMap.get(r.tool) ?? {
          tool: r.tool,
          calls: 0,
          producedBytes: 0,
          returnedBytes: 0,
          savedBytes: 0,
          savedTokensEst: 0,
        };
        existing.calls += c;
        existing.producedBytes += p;
        existing.returnedBytes += ret;
        existing.savedBytes += saved;
        existing.savedTokensEst = Math.round(existing.savedBytes / 4);
        toolMap.set(r.tool, existing);
      }
    } catch {
      // Skip non-matching or unreadable SQLite files
    } finally {
      db?.close();
    }
  }

  const savedBytes = Math.max(0, producedBytes - returnedBytes);
  const allTimeSavedBytes = Math.max(0, allTimeProduced - allTimeReturned);
  const reductionPct = producedBytes > 0 ? Math.round((savedBytes / producedBytes) * 1000) / 10 : 0;
  const tools = [...toolMap.values()].sort((a, b) => b.savedBytes - a.savedBytes || b.calls - a.calls);

  return {
    status: allTimeCalls > 0 ? "ok" : "no_data",
    dbCount,
    totalCalls,
    producedBytes,
    returnedBytes,
    savedBytes,
    savedTokensEst: Math.round(savedBytes / 4),
    reductionPct,
    allTimeSavedBytes,
    allTimeSavedTokensEst: Math.round(allTimeSavedBytes / 4),
    allTimeCalls,
    tools,
  };
}

function readFrontmatterChars(filePath: string): number {
  try {
    const txt = readFileSync(filePath, "utf8");
    const match = txt.match(/^---\s*\n([\s\S]*?)\n---/);
    return match ? match[1]!.length + filePath.length + 15 : 0;
  } catch {
    return 0;
  }
}

export function collectPluginOverhead(pluginsDir: string): PluginOverheadSummary {
  if (!existsSync(pluginsDir)) {
    return {
      pluginCount: 0,
      estimatedFixedTokensPerCall: 0,
      alwaysOnRuleTokens: 0,
      topPlugins: [],
    };
  }

  const rows: PluginOverheadRow[] = [];
  let totalRuleTokens = 0;
  let totalAllTokens = 0;

  let entries: Dirent[] = [];
  try {
    entries = readdirSync(pluginsDir, { withFileTypes: true });
  } catch {
    entries = [];
  }

  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const pluginPath = join(pluginsDir, entry.name);
    try {
      if (!statSync(pluginPath).isDirectory()) continue;
    } catch {
      continue;
    }

    const pluginJsonPath = join(pluginPath, "plugin.json");
    if (existsSync(pluginJsonPath)) {
      try {
        const meta = JSON.parse(readFileSync(pluginJsonPath, "utf8")) as { disabled?: boolean };
        if (meta.disabled === true) continue;
      } catch {
        // Ignore malformed JSONC/JSON
      }
    }

    let skillCount = 0;
    let skillMetaChars = 0;
    const skillsDir = join(pluginPath, "skills");
    if (existsSync(skillsDir)) {
      try {
        for (const s of readdirSync(skillsDir, { withFileTypes: true })) {
          const sf = join(skillsDir, s.name, "SKILL.md");
          if (existsSync(sf)) {
            skillCount += 1;
            skillMetaChars += readFrontmatterChars(sf);
          }
        }
      } catch {}
    }

    let agentCount = 0;
    let agentMetaChars = 0;
    const agentsDir = join(pluginPath, "agents");
    if (existsSync(agentsDir)) {
      try {
        for (const a of readdirSync(agentsDir)) {
          if (!a.endsWith(".md")) continue;
          agentCount += 1;
          agentMetaChars += readFrontmatterChars(join(agentsDir, a));
        }
      } catch {}
    }

    let alwaysOnRuleChars = 0;
    const rulesDir = join(pluginPath, "rules");
    if (existsSync(rulesDir)) {
      try {
        for (const r of readdirSync(rulesDir)) {
          if (!r.endsWith(".md")) continue;
          const txt = readFileSync(join(rulesDir, r), "utf8");
          const head = txt.slice(0, 350);
          const isConditional =
            head.includes("trigger: model_decision") ||
            head.includes("globs:") ||
            head.includes("alwaysApply: false");
          if (isConditional) {
            skillMetaChars += 140;
          } else {
            alwaysOnRuleChars += Buffer.byteLength(txt, "utf8");
          }
        }
      } catch {}
    }

    const alwaysOnRuleTokens = Math.round(alwaysOnRuleChars / 4);
    const totalTokens = Math.round((alwaysOnRuleChars + skillMetaChars + agentMetaChars) / 4);
    totalRuleTokens += alwaysOnRuleTokens;
    totalAllTokens += totalTokens;

    rows.push({
      name: entry.name,
      skills: skillCount,
      agents: agentCount,
      alwaysOnRuleTokens,
      totalTokens,
    });
  }

  rows.sort((a, b) => b.totalTokens - a.totalTokens);
  return {
    pluginCount: rows.length,
    estimatedFixedTokensPerCall: totalAllTokens,
    alwaysOnRuleTokens: totalRuleTokens,
    topPlugins: rows.slice(0, 8),
  };
}

export function collectTokenReport(options: CollectorOptions = {}): TokenReport {
  const now = options.now ?? new Date();
  const days = options.days ?? 7;
  const agDir = join(homedir(), ".gemini", "antigravity");
  const brainDir = options.brainDir ?? join(agDir, "brain");
  const summariesDbPath = options.summariesDbPath ?? join(agDir, "conversation_summaries.db");
  const contextModeDir =
    options.contextModeDir ?? (process.env.CONTEXT_MODE_DATA_DIR || join(homedir(), ".context-mode"));
  const pluginsDir = options.pluginsDir ?? join(homedir(), ".gemini", "config", "plugins");

  const cutoffMs = getCutoffMs(days, now);
  const { keys: dayKeys, cutoffMs: sevenDaysCutoffMs } = buildLast7DayKeys(now);
  const { keys: monthKeys, cutoffMs: twelveMonthsCutoffMs } = buildLast12MonthKeys(now);
  const fileMinMtimeMs =
    cutoffMs !== null ? Math.min(cutoffMs, sevenDaysCutoffMs, twelveMonthsCutoffMs) : null;

  const titles = loadSessionTitles(summariesDbPath);
  const dailyMap = new Map<string, DailySeriesPoint>(
    dayKeys.map((date) => [date, { date, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, calls: 0 }]),
  );
  const monthlyMap = new Map<string, MonthlySeriesPoint>(
    monthKeys.map((month) => [month, { month, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, calls: 0 }]),
  );
  const modelMap = new Map<string, ModelBreakdown>();
  const parsedSessions: SessionSummaryRow[] = [];

  let inputTokens = 0;
  let cacheReadTokens = 0;
  let outputTokens = 0;
  let callsCount = 0;

  if (existsSync(brainDir)) {
    let entries: Dirent[] = [];
    try {
      entries = readdirSync(brainDir, { withFileTypes: true });
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const transcriptPath = join(brainDir, entry.name, ".system_generated", "logs", "transcript.jsonl");
      if (!existsSync(transcriptPath)) continue;
      if (fileMinMtimeMs !== null) {
        try {
          const st = statSync(transcriptPath);
          if (st.mtimeMs < fileMinMtimeMs) continue;
        } catch {}
      }

      const parsed = parseTranscriptFile(
        entry.name,
        transcriptPath,
        cutoffMs,
        sevenDaysCutoffMs,
        twelveMonthsCutoffMs,
        dailyMap,
        monthlyMap,
        modelMap,
      );
      if (!parsed || parsed.callsCount === 0) continue;

      inputTokens += parsed.inputTokens;
      cacheReadTokens += parsed.cacheReadTokens;
      outputTokens += parsed.outputTokens;
      callsCount += parsed.callsCount;

      const totalTokens = parsed.inputTokens + parsed.cacheReadTokens + parsed.outputTokens;
      const needsCompact =
        parsed.userTurns >= 30 && parsed.checkpoints < Math.floor(parsed.userTurns / 20);

      parsedSessions.push({
        id: parsed.id,
        title: titles.get(parsed.id) ?? parsed.id.slice(0, 8),
        inputTokens: parsed.inputTokens,
        cacheReadTokens: parsed.cacheReadTokens,
        outputTokens: parsed.outputTokens,
        totalTokens,
        userTurns: parsed.userTurns,
        checkpoints: parsed.checkpoints,
        systemMsgBytes: parsed.systemMsgBytes,
        toolCalls: parsed.toolCalls,
        needsCompact,
        lastActiveAt: parsed.lastActiveAt,
      });
    }
  }

  const promptTotal = inputTokens + cacheReadTokens;
  const cacheHitPct = promptTotal > 0 ? Math.round((cacheReadTokens / promptTotal) * 1000) / 10 : 0;

  const daily = dayKeys.map((k) => dailyMap.get(k)!);
  const monthly = monthKeys.map((k) => monthlyMap.get(k)!);
  const models = [...modelMap.values()].sort((a, b) => b.totalTokens - a.totalTokens);
  const sessions = parsedSessions.sort((a, b) => b.totalTokens - a.totalTokens).slice(0, 10);

  return {
    generatedAt: now.toISOString(),
    days,
    totals: {
      inputTokens,
      cacheReadTokens,
      outputTokens,
      totalTokens: inputTokens + cacheReadTokens + outputTokens,
      cacheHitPct,
      callsCount,
    },
    daily,
    monthly,
    models,
    sessions,
    contextMode: collectContextModeStats(contextModeDir, cutoffMs),
    pluginOverhead: collectPluginOverhead(pluginsDir),
  };
}
