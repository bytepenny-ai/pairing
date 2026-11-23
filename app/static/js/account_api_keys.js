/* Settings > Account > API keys: the user's personal keys for pAIring's OpenAI-compatible /v1 (routers/openai_v1.py).
   A new key is shown once; afterwards only its first characters. */

class AccountApiKeys {
  constructor() {
    this.listEl = document.getElementById("api-keys-list");
    if (!this.listEl) return; // not on this settings page
    this.statusEl = document.getElementById("api-keys-status");
    this.newEl = document.getElementById("api-key-new");
    document.getElementById("api-keys-base").textContent = `${location.origin}/v1`;
    document.getElementById("api-key-generate").addEventListener("click", () => this.generate());
    this.load();
  }

  async load() {
    try {
      const keys = await api("/api/api-keys");
      this.listEl.replaceChildren(...(keys.length ? keys.map((k) => this.row(k)) : [this.text("p", "text-xs text-slate-500", "No keys yet. Create one below.")]));
    } catch (error) {
      this.statusEl.textContent = error.message;
    }
  }

  row(key) {
    const row = this.text("div", "flex items-center justify-between gap-3 rounded-lg bg-slate-900 border border-slate-800 px-3 py-2");
    const info = this.text("div", "min-w-0");
    const used = key.last_used_at ? `last used ${new Date(key.last_used_at).toLocaleString()}` : "never used";
    info.append(this.text("p", "text-sm text-slate-200 truncate", key.name),
      this.text("p", "text-[11px] text-slate-500 font-mono", `${key.prefix}… · ${used}`));
    const remove = this.text("button", "rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-400 hover:border-red-500 hover:text-red-400", "Delete");
    remove.type = "button";
    remove.addEventListener("click", async () => {
      if (!confirm(`Delete "${key.name}"? Scripts using it stop working at once.`)) return;
      await api(`/api/api-keys/${key.id}`, { method: "DELETE" });
      this.load();
    });
    row.append(info, remove);
    return row;
  }

  async generate() {
    const name = document.getElementById("api-key-name");
    try {
      const created = await api("/api/api-keys", { method: "POST", body: JSON.stringify({ name: name.value.trim() || "API key" }) });
      name.value = "";
      const example = `curl ${location.origin}/v1/chat/completions -H "Authorization: Bearer ${created.secret}" ` +
        `-H "Content-Type: application/json" -d '{"model": "<a model from /v1/models>", "messages": [{"role": "user", "content": "Hi"}]}'`;
      this.newEl.replaceChildren(
        this.text("p", "text-xs font-semibold text-slate-200", `Your new key "${created.key.name}": copy it now`),
        this.text("p", "text-xs text-slate-400", "It's shown only this once. If you lose it, delete it and create another."),
        this.keyField(created.secret),
        this.text("p", "text-[11px] text-slate-500 font-mono break-all", example),
      );
      this.newEl.classList.remove("hidden");
      this.statusEl.textContent = "";
      this.load();
    } catch (error) {
      this.statusEl.textContent = error.message;
    }
  }

  /* The new key in a read-only field, selected, with a Copy button. */
  keyField(secret) {
    const row = this.text("div", "flex items-center gap-2");
    const field = document.createElement("input");
    field.type = "text";
    field.readOnly = true;
    field.value = secret;
    field.className = "flex-1 min-w-0 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-sm text-slate-100";
    field.addEventListener("focus", () => field.select());
    const copy = this.text("button", "shrink-0 rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800", "Copy");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      field.select();
      try {
        await navigator.clipboard.writeText(secret);
      } catch (_) {
        document.execCommand("copy"); // http pages have no clipboard API
      }
      copy.textContent = "Copied";
    });
    row.append(field, copy);
    setTimeout(() => field.select(), 0);
    return row;
  }

  text(tag, className, content = "") {
    const node = document.createElement(tag);
    node.className = className;
    if (content) node.textContent = content;
    return node;
  }
}

new AccountApiKeys();
