# zyqentra-memory

Lets the team's agents save what they learn. OpenClaw already reads an agent's `MEMORY.md`
at the start of every session and searches its `memory/*.md` notes with `memory_search`, but
the agents have no file tools, so without this plugin they could read memory and never write it.

| Tool | Writes | Read back with |
|---|---|---|
| `zyqentra_memory_remember` | one line in the agent's `MEMORY.md` (facts, decisions, lessons, owner preferences) | loaded every session |
| `zyqentra_memory_note` | today's `memory/YYYY-MM-DD.md` in the agent's workspace | `memory_search`, `memory_get` |
| `zyqentra_team_note` | `<contentDir>/team/notes.md`, one signed line shared by the whole team | `zyqentra_team_notes` |
| `zyqentra_team_notes` | nothing (reads the team notes, filtered by a word or topic) | |

Refusals: text that looks like a phone number, an email address, an API key or a token is not
saved, because customer details and secrets never go in memory. `MEMORY.md` stops growing at
16 KB (past that OpenClaw trims what it loads); the team notes file starts over at 200 KB and
keeps the old one beside it.

The Inbox agent does not get these tools: it reads untrusted customer text.

Config: `contentDir`, the folder shared with the console (scripts/setup-gateway.mjs sets it).
