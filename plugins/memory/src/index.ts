import { Type, type TSchema } from "typebox";
import { defineToolPlugin } from "openclaw/plugin-sdk/tool-plugin";
import { KINDS, MAX_NOTE, MAX_REMEMBER, MAX_TEAM_NOTE, MemoryError, createMemory } from "./store.js";

type PluginConfig = { contentDir?: string };
type ToolContext = { workspaceDir?: string; agentId?: string };

const literals = <T extends string>(values: readonly T[]) => Type.Union(values.map((value) => Type.Literal(value)));

function memoryFor(config: PluginConfig | undefined, context: ToolContext) {
  return createMemory({
    workspaceDir: context.workspaceDir,
    contentDir: config?.contentDir ?? process.env.ZYQENTRA_CONTENT_DIR,
    agentId: context.agentId,
    timeZone: process.env.ZYQENTRA_TIMEZONE || "Asia/Colombo",
  });
}

/** A concrete tool for this agent's run. Refusals come back as text the agent can act on. */
function concrete<P>(spec: { name: string; label: string; description: string; parameters: TSchema }, run: (params: P) => unknown) {
  return {
    ...spec,
    execute: async (_toolCallId: string, params: P) => {
      let details: unknown;
      try {
        details = run(params);
      } catch (error) {
        if (!(error instanceof MemoryError)) throw error;
        details = { saved: false, error: error.message };
      }
      return { content: [{ type: "text" as const, text: JSON.stringify(details) }], details };
    },
  };
}

const remember = {
  name: "zyqentra_memory_remember",
  label: "Remember",
  description:
    "Save one durable fact, decision, lesson or owner preference to your MEMORY.md, which you see at the start of every " +
    "session. One short sentence, written so it still makes sense months from now. No customer details, no secrets.",
  parameters: Type.Object({
    text: Type.String({ description: `The thing to remember, under ${MAX_REMEMBER} characters.` }),
    kind: Type.Optional(literals(KINDS)),
  }),
};

const note = {
  name: "zyqentra_memory_note",
  label: "Write a note",
  description:
    "Add a working note to today's notes (memory/YYYY-MM-DD.md): what you did, what you found, what is next. " +
    "Find old notes later with memory_search. No customer details, no secrets.",
  parameters: Type.Object({
    text: Type.String({ description: `The note, under ${MAX_NOTE} characters. Several lines are fine.` }),
  }),
};

const teamNote = {
  name: "zyqentra_team_note",
  label: "Write a team note",
  description:
    "Share one note with the whole team: a decision the owner made, what worked or failed, a hand-off. " +
    "Every agent can read it with zyqentra_team_notes. One line, signed with your agent id.",
  parameters: Type.Object({
    text: Type.String({ description: `The note, under ${MAX_TEAM_NOTE} characters.` }),
    topic: Type.Optional(Type.String({ description: "A short label to find it by, e.g. 'ads', 'brand', 'zyoraerp launch'." })),
  }),
};

const teamNotes = {
  name: "zyqentra_team_notes",
  label: "Read team notes",
  description: "Read the team's shared notes, newest last. Read them before planning, so you build on what the team already knows.",
  parameters: Type.Object({
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description: "How many. Default 30." })),
    search: Type.Optional(Type.String({ description: "Only notes containing this word or topic." })),
  }),
};

export default defineToolPlugin({
  id: "zyqentra-memory",
  name: "Zyqentra Memory",
  description: "Let agents save what they learn: durable facts to MEMORY.md, daily notes, and notes shared with the whole team.",
  configSchema: Type.Object({
    contentDir: Type.Optional(Type.String({ description: "Folder shared with the console; team notes live in its team/ folder." })),
  }),
  tools: (tool) => [
    tool({
      ...remember,
      workspaceAccess: "execute",
      factory: ({ config, toolContext }) =>
        toolContext.workspaceDir
          ? concrete<{ text: string; kind?: (typeof KINDS)[number] }>(remember, (params) => memoryFor(config, toolContext).remember(params))
          : null,
    }),
    tool({
      ...note,
      workspaceAccess: "execute",
      factory: ({ config, toolContext }) =>
        toolContext.workspaceDir ? concrete<{ text: string }>(note, (params) => memoryFor(config, toolContext).note(params)) : null,
    }),
    tool({
      ...teamNote,
      workspaceAccess: false,
      factory: ({ config, toolContext }) =>
        concrete<{ text: string; topic?: string }>(teamNote, (params) => memoryFor(config, toolContext).teamNote(params)),
    }),
    tool({
      ...teamNotes,
      workspaceAccess: false,
      factory: ({ config, toolContext }) =>
        concrete<{ limit?: number; search?: string }>(teamNotes, (params) => memoryFor(config, toolContext).teamNotes(params)),
    }),
  ],
});
