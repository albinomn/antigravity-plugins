import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectContextModeStats, collectPluginOverhead, collectTokenReport } from "../src/collector.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "token-monitor-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("token-monitor collector", () => {
  test("aggregates transcript token metrics, titles, and needsCompact flag", () => {
    const root = makeTempDir();
    const brainDir = join(root, "brain");
    const sess1Logs = join(brainDir, "sess-1111", ".system_generated", "logs");
    mkdirSync(sess1Logs, { recursive: true });

    const now = new Date("2026-12-10T16:00:00Z");
    const lines: string[] = [];
    for (let i = 0; i < 32; i++) {
      lines.push(
        JSON.stringify({
          type: "USER_INPUT",
          created_at: "2026-12-10T15:00:00Z",
          content: "hello",
        }),
      );
    }
    lines.push(
      JSON.stringify({
        type: "SYSTEM_MESSAGE",
        created_at: "2026-12-10T15:01:00Z",
        content: "digest",
      }),
    );
    lines.push(
      JSON.stringify({
        type: "PLANNER_RESPONSE",
        created_at: "2026-12-10T15:02:00Z",
        model: "gemini-4-neon-medium",
        input_tokens: 1000,
        cache_read_tokens: 9000,
        output_tokens: 500,
        tool_calls: [{ name: "run_command" }],
      }),
    );
    // Old event outside 7d window
    lines.push(
      JSON.stringify({
        type: "PLANNER_RESPONSE",
        created_at: "2026-11-01T10:00:00Z",
        model: "gemini-4-neon-high",
        input_tokens: 50000,
        cache_read_tokens: 0,
        output_tokens: 1000,
      }),
    );
    writeFileSync(join(sess1Logs, "transcript.jsonl"), lines.join("\n"), "utf8");

    const summariesDbPath = join(root, "conversation_summaries.db");
    const db = new Database(summariesDbPath);
    db.exec("CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, title TEXT)");
    db.query("INSERT INTO conversation_summaries (conversation_id, title) VALUES (?1, ?2)").run(
      "sess-1111",
      "Token Audit Chat",
    );
    db.close();

    const report7d = collectTokenReport({
      days: 7,
      brainDir,
      summariesDbPath,
      contextModeDir: join(root, "missing-cm"),
      pluginsDir: join(root, "missing-plugins"),
      now,
    });

    expect(report7d.totals.inputTokens).toBe(1000);
    expect(report7d.totals.cacheReadTokens).toBe(9000);
    expect(report7d.totals.outputTokens).toBe(500);
    expect(report7d.totals.totalTokens).toBe(10500);
    expect(report7d.totals.cacheHitPct).toBe(90);
    expect(report7d.totals.callsCount).toBe(1);
    expect(report7d.sessions[0]?.title).toBe("Token Audit Chat");
    expect(report7d.sessions[0]?.userTurns).toBe(32);
    expect(report7d.sessions[0]?.needsCompact).toBe(true);
    expect(report7d.contextMode.status).toBe("no_data");

    // 7-day daily calendar series (zero-filled for empty days)
    expect(report7d.daily.length).toBe(7);
    expect(report7d.daily[0]?.date).toBe("2026-12-04");
    expect(report7d.daily[6]?.date).toBe("2026-12-10");
    expect(report7d.daily[6]?.inputTokens).toBe(1000);
    expect(report7d.daily[0]?.inputTokens).toBe(0);

    // 12-month monthly calendar series (independent of 7d filter)
    expect(report7d.monthly.length).toBe(12);
    expect(report7d.monthly[0]?.month).toBe("2026-01");
    expect(report7d.monthly[11]?.month).toBe("2026-12");
    expect(report7d.monthly[10]?.month).toBe("2026-11");
    expect(report7d.monthly[10]?.inputTokens).toBe(50000);
    expect(report7d.monthly[11]?.inputTokens).toBe(1000);

    const reportAll = collectTokenReport({
      days: 0,
      brainDir,
      summariesDbPath,
      contextModeDir: join(root, "missing-cm"),
      pluginsDir: join(root, "missing-plugins"),
      now,
    });
    expect(reportAll.totals.inputTokens).toBe(51000);
    expect(reportAll.models.length).toBe(2);
  });

  test("computes context-mode byte and token savings from SQLite events", () => {
    const root = makeTempDir();
    const cmProject = join(root, "projects", "abc");
    mkdirSync(cmProject, { recursive: true });
    const db = new Database(join(cmProject, "context.db"));
    db.exec(`
      CREATE TABLE events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        worktree TEXT NOT NULL,
        agent TEXT NOT NULL,
        kind TEXT NOT NULL,
        tool TEXT,
        sandbox_bytes INTEGER NOT NULL DEFAULT 0,
        returned_bytes INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
    `);
    const nowMs = Date.now();
    db.query(
      "INSERT INTO events (session_id, worktree, agent, kind, tool, sandbox_bytes, returned_bytes, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
    ).run("s1", "/w", "gemini", "cmd", "ctx_execute", 40000, 1000, nowMs);
    db.query(
      "INSERT INTO events (session_id, worktree, agent, kind, tool, sandbox_bytes, returned_bytes, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
    ).run("s1", "/w", "gemini", "cmd", "ctx_stats", 5000, 500, nowMs);
    db.close();

    const stats = collectContextModeStats(root, nowMs - 86_400_000);
    expect(stats.status).toBe("ok");
    expect(stats.dbCount).toBe(1);
    expect(stats.totalCalls).toBe(1);
    expect(stats.producedBytes).toBe(40000);
    expect(stats.returnedBytes).toBe(1000);
    expect(stats.savedBytes).toBe(39000);
    expect(stats.savedTokensEst).toBe(9750);
    expect(stats.reductionPct).toBe(97.5);
    expect(stats.tools[0]?.tool).toBe("ctx_execute");
  });

  test("calculates plugin static overhead from always-on rules and skill frontmatter", () => {
    const root = makeTempDir();
    const pDir = join(root, "sample-plugin");
    mkdirSync(join(pDir, "rules"), { recursive: true });
    mkdirSync(join(pDir, "skills", "my-skill"), { recursive: true });
    writeFileSync(join(pDir, "plugin.json"), JSON.stringify({ name: "sample-plugin" }), "utf8");
    writeFileSync(join(pDir, "rules", "AGENTS.md"), "A".repeat(400), "utf8");
    writeFileSync(
      join(pDir, "skills", "my-skill", "SKILL.md"),
      "---\nname: my-skill\ndescription: Short skill desc\n---\nBody",
      "utf8",
    );

    const overhead = collectPluginOverhead(root);
    expect(overhead.pluginCount).toBe(1);
    expect(overhead.alwaysOnRuleTokens).toBe(100);
    expect(overhead.topPlugins[0]?.skills).toBe(1);
    expect(overhead.estimatedFixedTokensPerCall).toBeGreaterThan(100);
  });
});
