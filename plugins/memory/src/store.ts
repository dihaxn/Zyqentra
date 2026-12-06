// What an agent remembers, as plain Markdown that OpenClaw already reads:
//
//   <workspace>/MEMORY.md              durable facts and decisions. OpenClaw loads it at the
//                                      start of every session.
//   <workspace>/memory/YYYY-MM-DD.md   the day's working notes. Found with memory_search.
//   <contentDir>/team/notes.md         notes the whole team shares (decisions, what worked).
//
// The agents have no file tools, so these appends are the only way they can write memory.
// Customer details and secrets never go in: notes that look like a phone number, an email
// address or a key are refused.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import path from "node:path";

export const KINDS = ["decision", "lesson", "preference", "fact"] as const;
export type Kind = (typeof KINDS)[number];

export const MAX_REMEMBER = 500;
export const MAX_NOTE = 4000;
export const MAX_TEAM_NOTE = 800;
/** Past this, MEMORY.md is trimmed when OpenClaw loads it, so we stop adding to it. */
export const MAX_MEMORY_BYTES = 16_000;
export const MAX_DAILY_BYTES = 64_000;
/** The team notes file starts over (the old one is kept beside it) past this size. */
export const MAX_TEAM_BYTES = 200_000;

const MEMORY_HEADER =
  "# Memory\n\nWhat I have learned and decided. Saved with zyqentra_memory_remember; the owner may edit or delete lines.\n\n";
const TEAM_HEADER =
  "# Team notes\n\nShared by the whole team. Saved with zyqentra_team_note; the owner may edit or delete lines.\n\n";

const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
// Nine or more digits, allowing spaces, dots, dashes and brackets between them: phone numbers.
const PHONE = /(?:\+?\d[\s().-]*){9,}/;
// Long unbroken runs of letters and digits, or well-known key prefixes: tokens and API keys.
const SECRET = /\b(?:sk-[A-Za-z0-9_-]{10,}|EAA[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|[A-Za-z0-9_-]{40,})\b/;

export class MemoryError extends Error {}

/** Refuse text that looks like customer contact details or a secret. */
export function checkSafe(text: string) {
  if (EMAIL.test(text) || PHONE.test(text)) {
    throw new MemoryError("This looks like it has a phone number or email address. Customer details stay in the inbox and lead tools, not in memory.");
  }
  if (SECRET.test(text)) throw new MemoryError("This looks like it has a key or token. Secrets never go in memory.");
}

/** One clean line: no control characters, no Markdown headings, bounded. */
export function oneLine(text: unknown, max: number): string {
  const clean = String(text ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[#>\-*\s]+/, "")
    .trim();
  if (!clean) throw new MemoryError("Nothing to save.");
  if (clean.length > max) throw new MemoryError(`Too long: keep it under ${max} characters.`);
  return clean;
}

/** Several lines are fine in a daily note, but no headings that could look like ours. */
function noteText(text: unknown): string {
  const clean = String(text ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/^#+\s*/gm, "")
    .trim();
  if (!clean) throw new MemoryError("Nothing to save.");
  if (clean.length > MAX_NOTE) throw new MemoryError(`Too long: keep a note under ${MAX_NOTE} characters.`);
  return clean;
}

export function stamp(now: number, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(now))
      .map((part) => [part.type, part.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

const size = (file: string) => (existsSync(file) ? statSync(file).size : 0);
const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");

export type MemoryOptions = {
  workspaceDir?: string;
  contentDir?: string;
  agentId?: string;
  timeZone?: string;
  now?: () => number;
};

export function createMemory({ workspaceDir, contentDir, agentId = "agent", timeZone = "Asia/Colombo", now = Date.now }: MemoryOptions) {
  const needWorkspace = () => {
    if (!workspaceDir) throw new MemoryError("This agent has no workspace, so it cannot save memory.");
    return workspaceDir;
  };
  const teamFile = () => {
    if (!contentDir) throw new MemoryError("Team notes need contentDir in the zyqentra-memory plugin config.");
    return path.join(contentDir, "team", "notes.md");
  };

  return {
    /** A durable fact or decision, added to MEMORY.md. */
    remember({ text, kind = "fact" }: { text: string; kind?: Kind }) {
      if (!KINDS.includes(kind)) throw new MemoryError(`kind must be one of ${KINDS.join(", ")}.`);
      const line = oneLine(text, MAX_REMEMBER);
      checkSafe(line);
      mkdirSync(needWorkspace(), { recursive: true });
      const file = path.join(needWorkspace(), "MEMORY.md");
      const current = read(file);
      if (current.toLowerCase().includes(line.toLowerCase())) return { saved: false, file: "MEMORY.md", reason: "Already in memory." };
      if (Buffer.byteLength(current) + line.length > MAX_MEMORY_BYTES) {
        throw new MemoryError("MEMORY.md is full. Save this as a daily note with zyqentra_memory_note, and ask the owner to tidy MEMORY.md.");
      }
      const { date } = stamp(now(), timeZone);
      appendFileSync(file, `${current ? "" : MEMORY_HEADER}- ${line} (${kind}, ${date})\n`);
      return { saved: true, file: "MEMORY.md" };
    },

    /** A working note for today, in memory/YYYY-MM-DD.md. */
    note({ text }: { text: string }) {
      const body = noteText(text);
      checkSafe(body);
      const { date, time } = stamp(now(), timeZone);
      const dir = path.join(needWorkspace(), "memory");
      mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${date}.md`);
      if (size(file) + body.length > MAX_DAILY_BYTES) throw new MemoryError("Today's notes are full. Keep notes short, or put the detail on a Workboard card.");
      appendFileSync(file, `${size(file) ? "" : `# Notes ${date}\n\n`}## ${time}\n\n${body}\n\n`);
      return { saved: true, file: `memory/${date}.md` };
    },

    /** A note for the whole team, signed with the agent's id. */
    teamNote({ text, topic }: { text: string; topic?: string }) {
      const line = oneLine(text, MAX_TEAM_NOTE);
      const label = topic ? oneLine(topic, 40) : "";
      checkSafe(`${label} ${line}`);
      const file = teamFile();
      mkdirSync(path.dirname(file), { recursive: true });
      if (size(file) > MAX_TEAM_BYTES) {
        const { date } = stamp(now(), timeZone);
        renameSync(file, path.join(path.dirname(file), `notes-until-${date}-${now()}.md`));
      }
      const { date, time } = stamp(now(), timeZone);
      appendFileSync(file, `${size(file) ? "" : TEAM_HEADER}- ${date} ${time} ${agentId}${label ? ` [${label}]` : ""}: ${line}\n`);
      return { saved: true };
    },

    /** The latest team notes, newest last, optionally only one topic or one word. */
    teamNotes({ limit = 30, search }: { limit?: number; search?: string } = {}) {
      const lines = read(teamFile())
        .split("\n")
        .filter((line) => line.startsWith("- "));
      const wanted = search ? lines.filter((line) => line.toLowerCase().includes(search.toLowerCase())) : lines;
      const take = Math.max(1, Math.min(100, Math.floor(limit)));
      return { total: wanted.length, notes: wanted.slice(-take).map((line) => line.slice(2)) };
    },
  };
}
