# Notion setup (5 minutes)

1. <https://www.notion.so/my-integrations> → **New integration** (internal) → copy the token (`ntn_…`) into `apps/api/.dev.vars` as `NOTION_TOKEN`.
2. **Notes**: open the pages you want the assistant to use (meeting notes, roadmap…) → `•••` → **Connections** → add your integration. Notion search only returns pages shared this way, so this is also the privacy boundary.
3. **Tasks** (for _"add task …"_): create a database with a title column (any name), share it with the integration, and put its id (the 32 characters in its URL) in `NOTION_TASKS_DB`. Without it, adding tasks is switched off and everything else still works.
4. Write your own notes. Do not paste copyrighted material.

What the app does: `POST /search` (pages only) → reads up to 2 pages' text blocks (max 1,800 characters each) → sends them to the AI as fenced untrusted data → answers with the page title as the source. Creating a task is `POST /pages` after you confirm.

The API version header defaults to `2022-06-28` (`NOTION_VERSION` to override).
