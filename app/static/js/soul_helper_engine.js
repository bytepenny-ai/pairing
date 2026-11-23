/* Soul > "Ask the helper": a small badge by its title says which engine answers it: pAIring's own chat model (the
   default), or an AI route of Soul's gateway an admin chose for it (like claude-fast). Admins click it to change;
   the choice is kept for everyone (routers/soul_helper.py, services/soul_helper_engine.py). */

class SoulHelperEngineBadge {
  constructor() {
    this.admin = document.getElementById("soul-root")?.dataset.admin === "yes";
    this.el = SoulDom.el("span", "relative inline-flex");
    this.badge = SoulDom.el("button", "rounded-full border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-300 hover:border-brand-500/60");
    this.badge.type = "button";
    this.badge.addEventListener("click", () => this.toggle().catch((error) => SoulDom.error(error.message)));
    this.panel = SoulDom.el("div", "absolute left-0 top-full z-30 mt-1 hidden w-72 space-y-2 rounded-md border border-slate-700 bg-slate-900 p-3 shadow-xl");
    this.el.append(this.badge, this.panel);
    this.load().catch(() => this.show(null));
  }

  async load() {
    const { route } = await api("/api/soul/helper/engine");
    this.show(route);
  }

  show(route) {
    this.route = route;
    this.badge.textContent = `⚙ ${route ? `Engine: ${route}` : "Engine: pAIring's model"}`;
    this.badge.title = (route ? `The helper answers with the AI route "${route}" (Soul > AI gateway).`
      : "The helper answers with pAIring's own chat model.") + (this.admin ? " Click to change." : " Admins can change it.");
    this.badge.disabled = !this.admin;
  }

  /* The choice: pAIring's own model, or one of the AI gateway's routes. */
  async toggle() {
    if (!this.panel.classList.contains("hidden")) { this.panel.classList.add("hidden"); return; }
    const routes = (await SoulApi.get("gateway/routes")).filter((r) => r.enabled !== false);
    const select = SoulDom.el("select", "w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100");
    select.appendChild(new Option("pAIring's own chat model (default)", ""));
    for (const r of routes) select.appendChild(new Option(`${r.name}  (${String(r.model).split(/[/:]/).pop()})`, r.name));
    select.value = this.route || "";
    const note = SoulDom.el("p", "text-[11px] text-slate-500", "Only the helper uses this. A gateway route's cost shows under \"ai-helper\" in the AI gateway's usage.");
    const buttons = SoulDom.el("div", "flex gap-2");
    buttons.append(SoulDom.button("Save", async (node) => {
      const saved = await api("/api/soul/helper/engine", { method: "PUT", body: JSON.stringify({ route: select.value || null }) });
      this.show(saved.route);
      await SoulDom.done(node, "Saved: the helper uses it from now on.", 1500);
      this.panel.classList.add("hidden");
    }, "primary"), SoulDom.button("Cancel", () => this.panel.classList.add("hidden")));
    this.panel.replaceChildren(SoulDom.el("p", "text-xs font-medium text-slate-200", "AI route (from the AI gateway page)"), select, note, buttons);
    this.panel.classList.remove("hidden");
  }
}
