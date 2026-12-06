# zyqentra-social

Agent tools for the marketing team:

| Tool | What it does |
| --- | --- |
| `zyqentra_social_queue_post` | Adds a post (caption + generated image/video) to the approval queue as `pending`. |
| `zyqentra_social_list_posts` | Lists the queue with status, the owner's review note and published links. |
| `zyqentra_social_insights` | Read-only recent posts and engagement for the Facebook Page, Instagram or TikTok. |

Agents **cannot publish**. The queue is a folder (`contentDir`) shared with the console; the
console shows each post, and only when a signed-in human clicks *Approve & publish* does it
post with the publishing tokens, which live in the console's environment, never the Gateway's.

Media must come from the OpenClaw state folder (`mediaRoots`), where `image_generate` and
`video_generate` save their output; other paths and symlinks out of it are refused.

Gateway environment (all optional, for insights only): `ZYQENTRA_META_READ_TOKEN`,
`META_PAGE_ID`, `META_IG_USER_ID`, `ZYQENTRA_TIKTOK_READ_TOKEN`, `META_GRAPH_VERSION`.
