# Changelog

Notable changes in each pAIring release. Security fixes are marked **Security**. Full release notes and news:
https://bytepenny.com/rss/

## 2.2.0 (2026-11-23)

- **Soul**: pAIring now works with a Soul server, the automations system (workflows, AI agents, an AI gateway and integrations with outside services). An admin connects it in **Soul > Connect** (its address and token); then everyone gets **Automations** in the menu. Soul runs on its own server, and pAIring works as before without it.
- **Automations** (every user): ready-made automations to run, **My runs**, **My connectors** (your own logins to outside services, with step-by-step help to connect them), **Schedules**, and **Approvals** for the steps that wait for a person.
- **Soul** page (admins and builders): **Overview** (the vault and the Soul servers, with unseal-all), **Connectors**, **Workflows** with a **Steps map** editor and an **AI helper** that drafts a workflow from a description, **Triggers** (schedules, webhooks, polls), **Runs**, **Approvals**, **MCP servers**, the **AI gateway** (routes, keys, budgets, usage) and the **Audit log**.
- A chat with tools on can run the automations its user may run. The AI helper answers with pAIring's chat model or with any AI route of the gateway.
- Soul and your other settings: one click adds Matricxon's models to Soul's AI gateway, and provider keys pAIring already holds (Claude, OpenRouter, ...) can be reused in Soul without typing them again.
- **Admin settings > Users > Groups**: groups of users, to choose who sees which published automation. **Settings > Account > API keys**: personal keys that let your own scripts call pAIring's OpenAI-compatible `/v1`, counted in your daily limits and in My stats.
- New engine **Anthropic Claude** (Admin settings > Connectors), with prompt caching; MCP tools work on it and on the other cloud engines.

- The chat's **Reasoning** chip has three settings: **Off**, **On** and **Auto** (the model decides). Off is now really off on Matricxon, which blocks the tokens that start reasoning: a Gemma 4 E2B reply with Reasoning off had reasoned silently for 260 tokens (about two minutes) before its first word. Auto sends no thinking switch, so the model's own default applies; its reasoning shows as progress, like On. The admin switch still turns Reasoning off for everyone.
- Inside: a reply's preparation before the model (history, notes and skills, earlier files, knowledge base, which model) is now a list of small stages (`app/services/chat_turn/`), each checked at startup for running after what it needs and timed in Stats > Visual chat workflow. Replies are unchanged.
- Prompt cache: a fresh install now starts with **Short index, details when needed**. An existing install keeps Stable order (or what it saved) until an admin changes it.
- Chat attachments and the knowledge base take **any text file**: code in any language (`.py`, `.js`, `.java`…), config, logs and data, even with no extension (a `Dockerfile`). A file is checked by its content, not its name: no zero bytes and almost no control characters at its start means text; a binary file (a program, a zip) is refused with a plain reason, in the browser at once and again on the server. PDF, Word, ODT, RTF, HTML, CSV and JSON keep their own readers. The file viewer shows code in a code font.
- Prompt cache, **Short index**: a new setting chooses how a skill is picked. **Automatic**: before each reply pAIring adds the skills that clearly fit the message by meaning (one embedding per message, shared with the knowledge-base search, skipped if the server is busy), and a tool model can still read one itself. **By chat command**: the user picks a skill for a message with `/use_skill`, which the chat's "/" menu offers anywhere in a message (typed by hand, it works anywhere too) with the chat's skills to choose from, or every skill the user may use when the chat has none. The picked skill shows as a small badge in the message box (× removes it) and on the sent message; the model never sees the command. A question is now embedded once per reply for the knowledge base, file follow-ups and skills together.
- Settings > Knowledge redesigned: the upload form opens from **Add files** in a floating window, and your files show as cards (5 a row) or a list, each with its type, size, chunks, date and whether chats can search it. Files can be grouped in folders (New, Rename, Delete; deleting a folder keeps its files) and moved between them, one at a time or several ticked together (Move to…, Delete, Select all); an upload goes into the folder you're in. **View** opens a file in the chat's file viewer (PDF, formatted Markdown or text, with Download). Folders are only a label, so moving a file never re-embeds it. Behind it, one `KnowledgeFiles` service owns listing, moving, deleting and folders with the same ownership checks everywhere.
- Admin settings > Inference > **Prompt cache**: how a chat's notes and skills are laid out, so changing them costs the engine as little re-reading as possible. **Stable order**: skills first, then notes, so a note edit re-reads only from the notes on. **Add changes as updates**: the prompt stays as the chat started and a change is added as a short update to the message where it happened, until the updates pass a set count or length (then one rebuild). **Short index, details when needed**: the prompt lists each skill in one line, and a skill's full text is added to the message whose question needs it (judged by the default embedding model; without one, every skill comes with the first message). **Keep unchanged blocks**: Matricxon keeps the parts after a change, moved to their new place instead of read again (approximate; other engines treat it as Stable order). The first three are exact on every engine. Any layout that fails falls back to Stable order for that reply.
- Prompt cache, **Short index, details when needed**: a model that can call tools reads a skill itself with a built-in `use_skill` tool when a request fits it; the skill's text then stays in the chat. Other models are still judged by the embedding model. A skill's full text never goes on a message with an image (it made the model miss the image), and the warm-up offers the same tools as the reply, so its cache matches.
- Prompt cache, **Add changes as updates** and **Short index**: turning a chat's tools on or off no longer re-reads it. With a model that can call tools, the chat's MCP tools are run through one built-in `use_tool` tool and listed in a short note when they are on, so the prompt's tool list never changes; `use_skill` is offered even before a chat's first skill. Chats there follow the server's current MCP tools: a tool an admin adds or removes reaches them as a short note with only the change, without the "update and re-read the whole chat" offer. The "re-reads the whole chat" warning on the Tools switch is skipped with Short index and Keep unchanged blocks.
- Prompt cache: with a model that can call tools, what the app tells it (an update to the notes, a skill it read, a skill added or removed) comes as tool results before the user's message, never inside it. A notice inside the message was read as a request: "OK" after adding a skill made the model write a user story. The skill list now says most requests need no skill, and each skill text starts with "follow this only if the request is this task".
- Prompt cache, **Add changes as updates**: an update whose message leaves the history window or is deleted is carried to the current message instead of rebuilding the prompt; a long update waits while the message has an image.
- A message with a text file and a prompt-cache update or skill is built the same way on every turn, so the next reply no longer re-reads from it.
- A started chat can still change its skills with any Prompt cache layout but Stable order, and its persona and rules with Add changes as updates or Keep unchanged blocks (the Skills chip and the note icons stay open), from the next message on. A channel's skill change then keeps Matricxon's cache for that chat.
- The system prompt now puts a chat's skills before its notes (they change less often).

- Chat commands have short and long forms: `/describe_short`, `/describe_long`, `/summarize_short` and `/summarize_long` (and `/summarise_…`), beside `/describe` and `/summarize`. Typing `/` in the message box lists every command with what it does. Commands are one catalog on the server (GET /api/chat/commands), so a new command needs no change in the page.

- Channels: deleting a post whose AI reply is still reading a long prompt removes the reply's "thinking" bubble too (it had no id yet, so it stayed), and the channel can be asked again at once. A post deleted while its reply was still being prepared gets no reply started.

- A chat deleted while its reply was still being prepared (searching a long file first) no longer gets a reply started for it on the engine. Building a file's search index stops at once when the embedding model can't embed at all, instead of trying every piece.

- Fixed: a chat's first message with a long file failed at once ("This reply didn't finish") when the "only part of the file fitted" note was placed under the message. A note that can't be shown no longer ends the reply, and a failed reply's note now says the browser's reason. A file just sent can be previewed before the reply starts.

- While the engine reads a long prompt, the reply shows how far it got and the time left, e.g. "Reading… 35% · about 12 min left", so a long file no longer looks stuck (a reload or leaving the chat stops a personal chat's reply).

- A long file gets a warning when it's attached: "ROADMAP.md is long: on this server the reply may take about 20 minutes to start", from the chat model's measured reading speed (the median of its latest replies, per engine node; a new chat assumes the slowest node).
- The reply timeout no longer cuts off a slow but working read: while the engine reports progress reading the prompt (Matricxon, and llama.cpp with `return_progress`), the timeout waits; from the first word, the reply gets the full timeout. A read with no progress for the whole timeout still fails.

- Chats remember earlier attachments: a follow-up question still sees a file's text (exactly as first sent, so the prompt cache keeps matching) and knows an image was attached, answering from the reply that described it.
- Long files in a chat are searched instead of repeated: a file over a share of the context window (Admin settings > System > Chat > Files in a chat, 25% by default) is split and embedded in the background after the first reply, for that chat only, and each later question gets the parts that match it. Needs a default embedding model; without one, files stay whole.
- When a long chat outgrows the context window, each file that leaves it keeps the reply about it as a summary, and the user is told once.
- Admin settings > System > Chat > Files in a chat > "Questions about an earlier image": **Answer from the description** (the default, fastest); **Show the image again** to the vision model, for any question within three messages of the image ("what kind of bird is that?") and later ones that mention a picture or photo; or **Description first, image if needed**: the chat's model answers from the earlier reply and hands over to the vision model ("Looking at the image again…") only when that description doesn't say.
- Short replies like "OK" or "thanks" never bring an earlier image back, in either image mode (one took a minute, re-reading the whole chat and the image). While the vision model takes over, the reply shows moving dots and "Looking at the image again…".
- A smarter rule for what a follow-up message needs: with an embedding model, its meaning is compared with the earlier image's description and with the long files' best-matching parts. Clearly related (0.35 and up by default) uses the image; clearly unrelated (under 0.10) leaves out the image and the file excerpts; in between, the image follows the recency rule. Both marks are under Files in a chat.
- The first message after an image reply is fast: the reply comes from the vision model, so the chat's own model had never read it and re-read the whole description on the next message (87 s for "OK" on a CPU). It now reads the chat in the background as soon as the image reply is done, and the next message reuses that from the prompt cache.
- A folder pAIring can't create or use at start (most often the NFS share not mounted yet after a reboot) stops it with a plain reason per folder and a mount hint, instead of a traceback; `scripts/start.sh` shows those lines.
- A follow-up question about an earlier image sends the vision model only the image and the question, not the whole chat: a prompt with an image is never reused from the engine's cache, so "Looking at the image again…" spent minutes re-reading the chat on a CPU.
- Manage models > Embedding models lists every installed embedding model, also one downloaded from Hugging Face outside the catalog (it stayed hidden). One the engine can't run shows "Not supported" with the reason and isn't offered as the default.
- `/describe` asks for 3 to 4 sentences instead of a detailed description: on a CPU the image reply is much faster to write and the chat's own model reads it again in seconds, not a minute. Details it leaves out come from the image itself on a follow-up question (Files in a chat).
- A chat model that reads images itself (Matricxon's Gemma 4 with its image file) answers images directly: no switch to the default vision model, earlier images go with their messages, and notes and skills stay in, so the next message reuses the engine's prompt cache. The image follow-up options and the warm-up only apply to a separate vision model.

## 2.1.3 (2026-11-11)

- Every log line starts with the date and time (`data/logs/app.log` and each instance's log), in the same format as Matricxon; the start-up database migration no longer swaps in a format without one.
- Admin settings > Models > Default models: "Replies to an image include": nothing (the default: just the message and the image), notes only, or notes and skills. Leaving them out makes image replies much faster on a CPU; text replies always include them.
- Chat attachments: after attaching, the message box fills in `/describe` (an image), `/summarize` (documents) or both for a mix, so a file can be sent without typing; add your own words after the command if you like. Files a model can't read (no vision model, a scanned PDF, an empty or damaged file) are refused when picked, with the reason.
- Admin settings > Models > Default models: a default forecasting model, preselected on the Forecast page.
- The Forecast page reads messy files: dates (any common format), newest-first rows, gaps, thousands separators and decimal commas, quoted cells, report lines above the table and older Excel exports. It refuses Excel workbooks, PDFs and pictures with a plain reason, and shows "About this forecast": time step, the dates covered, direction, likely range and any repeating pattern.
- Matricxon's wider CPU instructions setting is on by default for a new local Matricxon.
- Forecast page (sidebar, every user): paste numbers or upload a CSV and get the next values with a chart of the likely range, a table and a CSV download. Runs Google's TimesFM 2.5 on Matricxon; admins install it under Admin settings > Models > Forecasting models. Big files are read in the browser with a progress bar and Cancel (never uploaded); long forecasts keep the connection alive with no time limit by default. Max file size and time limit are admin settings shared by every server of a ring. Needs the matching Matricxon.

## 2.1.2 (2026-11-08)

- Memory pinning (Admin settings > Inference > Memory pinning): keep chosen models loaded on each Matricxon server. A square memory grid shows every server's RAM and GPU VRAM (a whole cluster at once), with moving dots for loads and unloads; pins are set per server or on every server that has the model, and chats prefer a server that has the model pinned (a chat still returns to the server holding its conversation, and busy servers still share the load). Each pin can choose RAM, GPU VRAM or auto. Uninstalling a model in a cluster removes its pin and unloads it on every node, and names any node that could not be cleaned. Needs the matching Matricxon.
- The cluster map shows "pAIring (ring mode)" when several pAIring servers share the database, with each server's name, IP and status in its panel.
- No limit of 120 remote servers per engine any more: a Matricxon cluster can have hundreds of nodes. A remote image server in a server ring must be an address every server reaches (not localhost).
- With more than one pAIring server on the database, the image engine runs only in remote mode, one image server every pAIring uses; in local mode image generation is off on every server (the Images Gen link shows Off) and local image engines are stopped, not uninstalled.
- Admin settings: a new Inference group holds Engine (was Inference engines), MCP servers and RAG (was under System).
- A server run by systemd restarts itself after an update when its user may run `sudo systemctl restart` (servers set up by `scripts/bootstrap_server.sh`), instead of asking for a manual restart.
- Update all also restarts a server that was updated without a restart (a pull or commit by hand), instead of calling it up to date; the version check names it.
- `scripts/start.sh` refuses to run as root with a clear message naming the user to start it as (`PAIRING_ALLOW_ROOT=1` for containers).
- The repository now ships its `.gitignore`: a server's clone no longer lists `.env`, caches and data as new files.
- Cluster > Servers: the last "Update all" box can be dismissed once it has ended.
- Cluster > Servers: removing an offline server also removes its offline instances; a running server's Remove is greyed out and says why. An ended "Update all" can be dismissed.
- Cluster > Servers shows each server's IP addresses under its name.
- With several local instances, saving from a browser on another machine no longer fails now and then with "Request blocked ... (CSRF check)".
- Local instances are set per server: a server sharing the database no longer runs another server's count (a new one starts with 1).
- With several local instances, a page load sent to one still starting is retried on another instead of failing with an error 500.
- A fresh install no longer fails at "Setting up the database" (No module named 'greenlet'): SQLAlchemy 2.1+ needs `sqlalchemy[asyncio]`.
- New server setup in two parts: `scripts/bootstrap_server.sh` once as root, then `scripts/setup_server.sh` as the pairing user, for a first pAIring or one joining existing pAIring servers (shared MySQL, SECRET_KEY, shared folders and Matricxon checked before install), with a checklist.
- The image engine shows "loading the model…" while it starts, and image requests wait for it instead of failing.
- A saved image model that was moved or deleted no longer shows as a stale entry on the engine page.
- Re-adding a model that is already listed points to its row instead of failing.
- **Security:** vulnerability reporting policy (SECURITY.md), CodeQL code scanning and Dependabot updates.
- Updated dependencies, including FastAPI 0.162.

## 2.1.1 (2026-11-03)

- Fixes after 2.1.

## 2.1 (2026-11-03)

- Skills: task instructions picked per chat or set for a whole channel, with 239 ready-made ones.
- Rolling updates: every pAIring server and Matricxon node updates in one step, from your own repository if you have one.
- Each reply shows its speed (tokens per second, time to first token). Chats export to Markdown.
- Daily usage limits per user. Files added to the knowledge folder are picked up without a restart.
- Matricxon API keys, set on one server or every cluster node, and the new sampling options.
- A new visual workflow design. Cluster mode fixes, including switching the engine while cluster mode is on.
- A Reasoning option on chats with Qwen 3.5 and Gemma 4.
- **Security:** CSRF protection.

## 2.0 (2026-10-20)

- Cloud connectors: Cloudflare Workers AI, DigitalOcean, OpenRouter, Gemini, Groq, NVIDIA NIM, Cohere and RunPod.
- New Matricxon engine settings. Design and session fixes, and fixes to the on-disk cache.

## 1.5 (2026-10-11)

- Cluster mode (BETA) for the Matricxon engine, managed from a live node map.
- Channel cache fixes, a channel reset for admins, and image generation and image-to-image fixes.

## 1.2 (2026-10-05)

- Tools through MCP. Sharing chat messages with channels. A chat cache panel in Settings.
- Math formulas in replies. Connectors for cloud GPUs. GPU and UI fixes.

## 1.0 (2026-09-22)

- First public release, under AGPL-3.0.
