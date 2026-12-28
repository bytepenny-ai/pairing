/* A route's backup routes, on the route forms: other routes tried in this order when the route can't take a request
   (Soul's route.fallbacks). Text only: nothing from the server is read as HTML. */
class SoulBackupRoutes {
  static ABOUT = "Tried in this order when this route can't take a request: its provider fails, its budget is used up, or a safety rule skips it. Works for API calls, workflows and everything else that uses this route.";

  /* route: the one being edited (null: a new one); routes: all of them, to choose from. */
  constructor(route, routes) {
    this.self = route?.name;
    this.routes = routes || [];
    this.names = [...(route?.fallbacks || [])];
    this.el = SoulDom.el("div", "space-y-1.5");
    this.list = SoulDom.el("ol", "space-y-1");
    this.picker = SoulDom.el("select", "w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100");
    this.picker.setAttribute("aria-label", "Add a backup route");
    this.picker.addEventListener("change", () => {
      if (this.picker.value) this.names.push(this.picker.value);
      this.draw();
    });
    this.el.append(SoulDom.el("p", "text-xs text-slate-400", "Backup routes"), this.list, this.picker,
      SoulDom.el("p", "text-[11px] text-slate-500", SoulBackupRoutes.ABOUT));
    this.draw();
  }

  draw() {
    this.list.replaceChildren(...this.names.map((name, i) => this.row(name, i)));
    const free = this.routes.filter((r) => r.name !== this.self && !this.names.includes(r.name));
    const first = free.length ? "Add a backup route…" : this.names.length ? "No other routes to add" : "No other routes yet: add another route first";
    this.picker.replaceChildren(new Option(first, ""), ...free.map((r) => new Option(r.model && r.model !== r.name ? `${r.name} · ${r.model}` : r.name, r.name)));
    this.picker.disabled = !free.length;
  }

  row(name, i) {
    const row = SoulDom.el("li", "flex items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1");
    const known = this.routes.find((r) => r.name === name);
    const state = !known ? " (deleted)" : known.enabled === false ? " (off)" : "";
    const buttons = SoulDom.el("span", "flex shrink-0 gap-1");
    buttons.append(this.button("↑", `Move ${name} up`, i === 0, () => this.swap(i, i - 1)),
      this.button("↓", `Move ${name} down`, i === this.names.length - 1, () => this.swap(i, i + 1)),
      this.button("✕", `Remove ${name}`, false, () => this.names.splice(i, 1)));
    row.append(SoulDom.el("span", "min-w-0 break-words text-xs text-slate-200", `${i + 1}. ${name}${state}`), buttons);
    return row;
  }

  button(text, label, disabled, act) {
    const node = SoulDom.el("button", "rounded px-1.5 text-xs text-slate-400 hover:bg-slate-800 disabled:opacity-30", text);
    Object.assign(node, { type: "button", title: label, disabled });
    node.setAttribute("aria-label", label);
    node.addEventListener("click", () => { act(); this.draw(); });
    return node;
  }

  swap(a, b) { [this.names[a], this.names[b]] = [this.names[b], this.names[a]]; }

  values() { return { fallbacks: [...this.names] }; }
}
