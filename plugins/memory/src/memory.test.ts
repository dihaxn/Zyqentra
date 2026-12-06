import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import plugin from "./index.js";
import { MAX_MEMORY_BYTES, MemoryError, checkSafe, createMemory, oneLine, stamp } from "./store.js";

// 2026-12-06 10:15 UTC is 15:45 in Colombo.
const NOW = Date.UTC(2026, 11, 6, 10, 15);

function setup() {
  const root = mkdtempSync(path.join(os.tmpdir(), "zq-memory-"));
  const workspaceDir = path.join(root, "workspace");
  const contentDir = path.join(root, "content");
  const memory = createMemory({ workspaceDir, contentDir, agentId: "strategist", timeZone: "Asia/Colombo", now: () => NOW });
  return { workspaceDir, contentDir, memory };
}

describe("remember", () => {
  it("adds a dated line to MEMORY.md and skips repeats", () => {
    const { workspaceDir, memory } = setup();
    expect(memory.remember({ text: "Owner wants Sinhala and English captions on every post.", kind: "preference" })).toEqual({ saved: true, file: "MEMORY.md" });
    const again = memory.remember({ text: "owner wants sinhala and english captions on every post." });
    expect(again.saved).toBe(false);
    const text = readFileSync(path.join(workspaceDir, "MEMORY.md"), "utf8");
    expect(text).toMatch(/^# Memory/);
    expect(text).toContain("- Owner wants Sinhala and English captions on every post. (preference, 2026-12-06)");
    expect(text.match(/captions/g)).toHaveLength(1);
  });

  it("refuses customer details, secrets, empty text and a full file", () => {
    const { workspaceDir, memory } = setup();
    expect(() => memory.remember({ text: "Call Nimal on 077 123 4567 about the shop" })).toThrow(/phone number or email/);
    expect(() => memory.remember({ text: "Customer is nimal@example.com" })).toThrow(/phone number or email/);
    expect(() => memory.remember({ text: "Key sk-ant-api03-abcdefghijklmnop" })).toThrow(/key or token/);
    expect(() => memory.remember({ text: "   " })).toThrow(MemoryError);
    expect(() => memory.remember({ text: "x".repeat(501) })).toThrow(/Too long/);
    expect(() => memory.remember({ text: "fine", kind: "rumour" as never })).toThrow(/kind must be/);
    mkdirSync(workspaceDir, { recursive: true });
    writeFileSync(path.join(workspaceDir, "MEMORY.md"), "a".repeat(MAX_MEMORY_BYTES));
    expect(() => memory.remember({ text: "One more thing" })).toThrow(/MEMORY.md is full/);
  });

  it("keeps a saved line on one line, without heading marks", () => {
    expect(oneLine("## New rule\nnever boost on Sundays", 100)).toBe("New rule never boost on Sundays");
  });

  it("needs a workspace", () => {
    const memory = createMemory({ contentDir: "/tmp/x" });
    expect(() => memory.remember({ text: "Something" })).toThrow(/no workspace/);
  });
});

describe("notes", () => {
  it("appends to today's file in the owner's time zone", () => {
    const { workspaceDir, memory } = setup();
    expect(memory.note({ text: "Audited zyoraerp.com.\n# Next: fix titles" })).toEqual({ saved: true, file: "memory/2026-12-06.md" });
    memory.note({ text: "Second note" });
    const text = readFileSync(path.join(workspaceDir, "memory", "2026-12-06.md"), "utf8");
    expect(text).toMatch(/^# Notes 2026-12-06\n\n## 15:45\n\nAudited zyoraerp.com.\nNext: fix titles\n\n## 15:45\n\nSecond note\n/);
  });

  it("refuses customer details in a note", () => {
    const { memory } = setup();
    expect(() => memory.note({ text: "Lead: +94 75 189 7004 wants a website" })).toThrow(/phone number/);
  });
});

describe("team notes", () => {
  it("are signed, shared and searchable", () => {
    const { contentDir, memory } = setup();
    memory.teamNote({ text: "Owner approved a LKR 1,000/day cap for chat ads.", topic: "ads" });
    const marketer = createMemory({ contentDir, agentId: "marketer", now: () => NOW + 60_000 });
    marketer.teamNote({ text: "Reels with a screen recording got 3x the views of stills." });
    const all = marketer.teamNotes();
    expect(all.total).toBe(2);
    expect(all.notes[0]).toBe("2026-12-06 15:45 strategist [ads]: Owner approved a LKR 1,000/day cap for chat ads.");
    expect(all.notes[1]).toMatch(/^2026-12-06 15:46 marketer: Reels/);
    expect(marketer.teamNotes({ search: "ADS" }).notes).toHaveLength(1);
    expect(marketer.teamNotes({ limit: 1 }).notes[0]).toMatch(/Reels/);
    expect(readdirSync(path.join(contentDir, "team"))).toEqual(["notes.md"]);
  });

  it("are empty before anyone writes, and refuse secrets", () => {
    const { memory } = setup();
    expect(memory.teamNotes()).toEqual({ total: 0, notes: [] });
    expect(() => memory.teamNote({ text: "token EAAGm0PX4ZCpsBAKZCZBabcdefghijklmnop" })).toThrow(/key or token/);
    expect(() => createMemory({}).teamNotes()).toThrow(/contentDir/);
  });
});

describe("helpers", () => {
  it("formats dates in the given time zone", () => {
    expect(stamp(Date.UTC(2026, 11, 6, 19, 0), "Asia/Colombo")).toEqual({ date: "2026-12-07", time: "00:30" });
  });

  it("lets ordinary marketing text through", () => {
    expect(() => checkSafe("Budget LKR 20,000 a month; best time 7-9 PM; 2026 plan v2")).not.toThrow();
  });
});

describe("plugin", () => {
  it("builds its tools from the agent's own workspace and returns refusals as text", async () => {
    const { workspaceDir, contentDir } = setup();
    const entry = plugin as unknown as { register: (api: unknown) => void };
    const factories: Array<(ctx: unknown) => unknown> = [];
    entry.register({
      pluginConfig: { contentDir },
      registerTool: (tool: unknown) => {
        if (typeof tool === "function") factories.push(tool as (ctx: unknown) => unknown);
      },
      on: () => {},
      logger: { info() {}, warn() {}, error() {}, debug() {} },
    });
    const tools = factories
      .flatMap((factory) => [factory({ workspaceDir, agentId: "lead" })].flat())
      .filter(Boolean) as Array<{ name: string; execute: (id: string, params: unknown) => Promise<{ details: unknown }> }>;
    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
    expect(Object.keys(byName).sort()).toEqual(["zyqentra_memory_note", "zyqentra_memory_remember", "zyqentra_team_note", "zyqentra_team_notes"]);
    expect((await byName.zyqentra_memory_remember.execute("1", { text: "Lead plans on Mondays." })).details).toEqual({ saved: true, file: "MEMORY.md" });
    expect(readFileSync(path.join(workspaceDir, "MEMORY.md"), "utf8")).toContain("Lead plans on Mondays.");
    const refused = (await byName.zyqentra_memory_remember.execute("2", { text: "mail me at a@b.co" })).details as { saved: boolean; error: string };
    expect(refused.saved).toBe(false);
    expect(refused.error).toMatch(/email/);
  });
});
