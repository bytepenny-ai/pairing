/* Admin settings > Users > Groups (routers/access_admin.py): make groups and choose their members. Soul gets each
   user's groups, so an automation can be published to some groups only. */

class SettingsGroups {
  constructor() {
    this.listEl = document.getElementById("group-list");
    if (!this.listEl) return;
    this.editorEl = document.getElementById("group-editor");
    document.getElementById("add-group-btn").addEventListener("click", () => this.edit(null));
    this.load();
  }

  async load() {
    try {
      [this.groups, this.users] = await Promise.all([api("/api/groups"), api("/api/settings/users")]);
    } catch (error) {
      this.listEl.replaceChildren(this.el("p", "text-xs text-red-400", error.message));
      return;
    }
    const names = Object.fromEntries(this.users.map((u) => [u.id, u.username]));
    this.listEl.replaceChildren(...(this.groups.length ? this.groups.map((g) => {
      const row = this.el("div", "flex items-center justify-between gap-3 rounded-lg bg-slate-900 border border-slate-800 px-3 py-2");
      const info = this.el("div", "min-w-0");
      const members = g.member_ids.map((id) => names[id] || "?").join(", ") || "no members";
      info.append(this.el("p", "text-sm text-slate-200 truncate", g.name),
        this.el("p", "text-[11px] text-slate-500 truncate", `${g.member_ids.length} · ${members}${g.description ? " · " + g.description : ""}`));
      const buttons = this.el("div", "flex shrink-0 gap-2");
      buttons.append(this.button("Edit", () => this.edit(g)), this.button("Delete", async () => {
        if (!confirm(`Delete the group "${g.name}"? Automations published to it only will be seen by admins only.`)) return;
        await api(`/api/groups/${g.id}`, { method: "DELETE" });
        this.load();
      }, true));
      row.append(info, buttons);
      return row;
    }) : [this.el("p", "text-xs text-slate-500", "No groups yet.")]));
  }

  edit(group) {
    const box = this.el("div", "space-y-3 rounded-lg bg-slate-900 border border-slate-800 px-4 py-3");
    const name = this.input("Name", group?.name || "");
    const description = this.input("Description (optional)", group?.description || "");
    const members = this.el("div", "grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-56 overflow-y-auto");
    const chosen = new Set(group?.member_ids || []);
    for (const user of this.users) {
      const label = this.el("label", "flex items-center gap-2 text-xs text-slate-300");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = user.id;
      box.checked = chosen.has(user.id);
      label.append(box, document.createTextNode(user.username));
      members.appendChild(label);
    }
    const status = this.el("span", "text-xs text-slate-500");
    const save = this.button(group ? "Save" : "Create group", async () => {
      const body = {
        name: name.field.value.trim(), description: description.field.value.trim(),
        member_ids: [...members.querySelectorAll("input:checked")].map((b) => b.value),
      };
      try {
        await api(group ? `/api/groups/${group.id}` : "/api/groups", { method: group ? "PUT" : "POST", body: JSON.stringify(body) });
        this.editorEl.classList.add("hidden");
        this.load();
      } catch (error) {
        status.textContent = error.message;
      }
    });
    save.className = "rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-500";
    const row = this.el("div", "flex items-center gap-2");
    row.append(save, this.button("Cancel", () => this.editorEl.classList.add("hidden")), status);
    box.append(this.el("p", "text-xs font-semibold text-slate-200", group ? `Edit "${group.name}"` : "New group"),
      name.wrap, description.wrap, this.el("p", "text-xs text-slate-400", "Members"), members, row);
    this.editorEl.replaceChildren(box);
    this.editorEl.classList.remove("hidden");
  }

  input(label, value) {
    const wrap = this.el("label", "block text-xs text-slate-400", label);
    const field = document.createElement("input");
    field.type = "text";
    field.value = value;
    field.className = "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
    wrap.appendChild(field);
    return { wrap, field };
  }

  button(label, onClick, danger = false) {
    const node = this.el("button", danger
      ? "rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-400 hover:border-red-500 hover:text-red-400"
      : "rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800", label);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  el(tag, className, text = "") {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }
}

new SettingsGroups();
