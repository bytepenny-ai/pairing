/* Soul > MCP servers (admins): outside MCP servers agents may use, only once approved (Soul's mcp_gateway/). Approval
   pins each tool's definition by a hash; a tool that changes later is blocked, and its server waits here for review.
   Tokens are write-only, like every secret. */

const SOUL_MCP_HELP = {
  title: "MCP servers", tip: "How MCP servers work", heading: "Outside MCP servers", paragraphs: true,
  help: [
    "An MCP server offers tools (search docs, open a ticket…) that AI agents can call. Add one with its address and, if it needs one, its token. It starts as pending: no agent can use it yet.",
    "Read its tools and their descriptions, then Approve. Approving pins each tool's definition (name, description, inputs) by a fingerprint.",
    "Before every call Soul reads the live definition again. If a tool changed (a new hidden instruction, a new input) or vanished, the call is refused, the run stops, and the server shows as changed here until you look and approve again. The model only ever sees the approved description.",
    "In a workflow, an agent step lists the tools it may use, like mcp.docs.search. Tools that say they only read run without asking; others wait for a person's approval, like any tool that changes data.",
  ],
};

class SoulMcpServers {
  constructor() {
    this.listEl = document.getElementById("soul-mcp-list");
    this.formEl = document.getElementById("soul-mcp-form");
  }

  async load() {
    const servers = await SoulApi.get("mcp-servers");
    this.listEl.replaceChildren(...(servers.length ? servers.map((s) => this.card(s))
      : [SoulDom.el("p", "text-xs text-slate-500", "No MCP servers yet.")]));
    const head = SoulDom.el("div", "flex items-center gap-2"); // above the list; the form opens in the side panel
    head.append(SoulDom.button("Add an MCP server", () => this.form(), "primary"), SoulConnectorHelp.link(SOUL_MCP_HELP));
    this.formEl.replaceChildren(head);
  }

  card(server) {
    const box = SoulDom.el("div", "rounded-lg border border-slate-800 bg-slate-900 px-4 py-3 space-y-2");
    const head = SoulDom.el("div", "flex flex-wrap items-center justify-between gap-2");
    const chip = SoulDom.statusChip(server.status === "approved" ? "succeeded" : server.status === "changed" ? "failed" : "waiting");
    chip.textContent = server.status;
    head.append(SoulDom.el("p", "text-sm text-slate-200", `${server.name} · ${server.url}`), chip);
    const meta = [server.has_token ? "with a token" : "no token",
      server.approved_by ? `approved by ${server.approved_by} ${SoulDom.time(server.approved_at)}` : "not approved",
      server.checked_at ? `checked ${SoulDom.time(server.checked_at)}` : ""].filter(Boolean).join(" · ");
    box.append(head, SoulDom.el("p", "text-[11px] text-slate-500", meta));
    if (server.last_error) box.appendChild(SoulDom.el("p", "text-[11px] text-red-400", server.last_error));
    if (server.status === "changed") {
      box.appendChild(SoulDom.el("p", "text-[11px] text-warning-400", "A tool changed or vanished since approval: its calls are blocked. Check what changed, then approve again if it's fine."));
    }
    const tools = SoulDom.el("ul", "space-y-1");
    for (const tool of server.tools) {
      const line = SoulDom.el("li", "text-xs text-slate-300");
      line.append(SoulDom.el("span", "font-mono text-slate-100", `mcp.${server.name}.${tool.name}`),
        SoulDom.el("span", "text-slate-500", ` · ${tool.read_only ? "reads only" : "may change data"} · #${tool.hash}`),
        SoulDom.el("span", "block text-[11px] text-slate-400", tool.description || "(no description)"));
      tools.appendChild(line);
    }
    if (!server.tools.length) tools.appendChild(SoulDom.el("li", "text-xs text-slate-500", "No tools listed."));
    const buttons = SoulDom.el("div", "flex flex-wrap gap-2");
    if (server.status !== "approved") {
      buttons.appendChild(SoulDom.button(server.status === "changed" ? "Approve again" : "Approve", async () => {
        if (!confirm(`Approve the tools of "${server.name}" as they are now? Agents may then use them.`)) return;
        await SoulApi.post(`mcp-servers/${server.id}/approve`);
        await this.load();
        SoulDom.notice(`${server.name} approved: its tools are pinned.`);
      }, "primary"));
    }
    buttons.appendChild(SoulDom.button("Check now", async () => {
      const diff = await SoulApi.post(`mcp-servers/${server.id}/check`);
      const parts = [["changed", diff.changed], ["gone", diff.removed], ["new (not usable until approved)", diff.added]]
        .filter(([, names]) => names.length).map(([what, names]) => `${what}: ${names.join(", ")}`);
      await this.load();
      SoulDom.notice(parts.length ? `${server.name}: ${parts.join(" · ")}` : `${server.name}: no changes.`);
    }));
    if (server.status === "approved") {
      buttons.appendChild(SoulDom.button("Disable", async () => { await SoulApi.post(`mcp-servers/${server.id}/disable`); await this.load(); }));
    }
    buttons.appendChild(SoulDom.button("Edit", () => this.form(server)));
    buttons.appendChild(SoulDom.button("Delete", async () => {
      if (!confirm(`Delete "${server.name}"? Agents that list its tools will fail.`)) return;
      await SoulApi.del(`mcp-servers/${server.id}`);
      await this.load();
    }, "danger"));
    box.append(tools, buttons);
    return box;
  }

  /* Add a server, or (server given) change a saved one's address or token. Test lists its tools without saving. */
  form(server = null) {
    const name = SoulDom.input("Name (small letters, digits, _; tools become mcp.<name>.<tool>)", { placeholder: "docs" });
    const url = SoulDom.input("Address", { placeholder: "https://mcp.example.com/mcp", value: server?.url || "" });
    const token = SoulDom.input(server?.has_token ? "New token (empty: keep the saved one)" : "Token (optional, saved encrypted, never shown again)",
      { type: "password" });
    const result = SoulDom.el("div", "hidden text-[11px] break-words");
    const typed = () => ({ url: url.field.value.trim(), token: token.field.value });
    const buttons = SoulDom.el("div", "flex flex-wrap gap-2 pt-1");
    const save = server
      ? SoulDom.button("Save changes", async (node) => {
        SoulMcpServers.check(null, typed().url);
        const moved = typed().url !== server.url;
        if (moved && !confirm("A new address is a new server to review: it waits for approval again. Save?")) return;
        await SoulApi.put(`mcp-servers/${server.id}`, typed());
        await SoulDom.done(node, moved ? `${server.name}: saved. Read its tools, then Approve again.` : `${server.name}: saved.`, moved ? 3000 : 2200);
        SoulSidePanel.close();
        await this.load();
      }, "primary")
      : SoulDom.button("Add (it waits for approval)", async (node) => {
        SoulMcpServers.check(name.field.value.trim(), typed().url);
        const added = await SoulApi.post("mcp-servers", { name: name.field.value.trim(), ...typed() });
        await SoulDom.done(node, `${added.name} added: ${added.tools.length} tools listed. Read them, then Approve.`, 3000);
        SoulSidePanel.close();
        await this.load();
      }, "primary");
    const test = SoulDom.button("Test", async () => {
      SoulMcpServers.check(null, typed().url);
      result.className = "text-[11px] break-words text-slate-400";
      result.textContent = "Testing…";
      const done = await SoulApi.post("mcp-servers/test", { ...typed(), server_id: server?.id || null });
      result.className = `text-[11px] break-words ${done.ok ? "text-emerald-400" : "text-red-400"}`;
      result.textContent = done.tools.length ? `${done.message}: ${done.tools.join(", ")}` : done.message;
    });
    buttons.append(save, test, SoulDom.button("Cancel", () => SoulSidePanel.close()));
    const fields = server ? [url.wrap, token.wrap] : [name.wrap, url.wrap, token.wrap];
    const body = SoulDom.el("div", "space-y-3");
    body.append(...fields, buttons, result);
    SoulSidePanel.open("30rem", server ? `Edit "${server.name}"` : "Add an MCP server", [body], "text-slate-100");
  }

  /* The same rules as Soul's, said plainly before anything is sent (name: null when not asked). */
  static check(name, url) {
    if (name !== null && !/^[a-z][a-z0-9_]{0,39}$/.test(name)) {
      throw new Error("The name may use small letters, digits and _ only, start with a letter, and be up to 40 characters (like docs or my_tools): it becomes part of the tools' names.");
    }
    if (!/^https?:\/\/\S+$/.test(url)) {
      throw new Error("The address must start with https:// (or http://) and have no spaces, like https://mcp.example.com/mcp.");
    }
  }
}
