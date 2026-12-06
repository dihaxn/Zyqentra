# zyqentra-inbox

Tools for the Inbox agent (and read-only views for the Lead):

| Tool | What it does |
| --- | --- |
| `zyqentra_inbox_list` | Conversations and who is waiting for a reply. |
| `zyqentra_inbox_read` | One conversation's recent messages, the current draft and saved order details. |
| `zyqentra_inbox_draft_reply` | Saves a draft reply with an intent and an optional hand-over to a person. |
| `zyqentra_inbox_save_lead` | Saves order details (name, business, need, budget, deadline, phone). |
| `zyqentra_inbox_leads` | Recent leads, for the Lead's report. |

Agents **cannot send messages**. Conversations arrive through the console's webhook and are
stored in `<contentDir>/inbox/threads/`; this plugin only reads them. Drafts and leads are
separate files that only this plugin writes. The console sends a draft after a human approves
it, with messaging tokens that live only in the console's environment.

Customer text is untrusted: control characters are stripped, lengths are bounded, and the read
tool labels it as data. The Inbox agent has no other tools (no web, memory, Workboard or
delegation), so a hostile message has nothing to reach.
