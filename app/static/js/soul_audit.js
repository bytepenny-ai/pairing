/* Soul > Audit log (admins): search and filter the log a page at a time (Soul's /api/audit, newest first). Rows are
   simple; clicking one opens its full details in a side panel. Below: the chain check and how long the log keeps
   entries (older ones go to archive files on Soul's server: soul_audit_keeping.js). */

const SOUL_AUDIT_PAGE = 50;
const SOUL_AUDIT_REFRESH_MS = 30000;

class SoulAudit {
  constructor() {
    this.root = document.getElementById("soul-audit");
    this.cursors = []; // the "before" of each newer page, to go back
    this.before = null;
    this.timer = null;
    this.keeping = new SoulAuditKeeping(() => this.reload());
  }

  async load() {
    if (!this.form) this.build();
    await Promise.all([this.loadActions(), this.reload(), this.keeping.load()]);
  }

  build() {
    const css = "rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100";
    this.text = SoulDom.el("input", `${css} min-w-0 flex-1`);
    this.text.placeholder = "Search: words in the action, who, target or details";
    this.action = SoulDom.el("select", css);
    this.actor = SoulDom.el("input", `${css} w-36`);
    this.actor.placeholder = "Who";
    this.since = SoulDom.el("input", css);
    this.until = SoulDom.el("input", css);
    for (const [field, title] of [[this.since, "From (inclusive)"], [this.until, "To (inclusive)"]]) {
      field.type = "date";
      field.title = title;
    }
    const auto = SoulDom.checkbox("Refresh every 30 s");
    auto.field.addEventListener("change", () => this.autoRefresh(auto.field.checked));
    const search = () => this.first().catch((error) => SoulDom.error(error.message));
    for (const field of [this.text, this.actor]) field.addEventListener("keydown", (e) => { if (e.key === "Enter") search(); });
    for (const field of [this.action, this.since, this.until]) field.addEventListener("change", search);
    const clear = SoulDom.button("Clear", () => {
      for (const field of [this.text, this.actor, this.since, this.until]) field.value = "";
      this.action.value = "";
      return this.first();
    });
    this.form = SoulDom.el("div", "space-y-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-3");
    const row1 = SoulDom.el("div", "flex flex-wrap gap-2");
    row1.append(this.text, SoulDom.button("Search", () => this.first(), "primary"), clear);
    const row2 = SoulDom.el("div", "flex flex-wrap items-center gap-2");
    row2.append(this.action, this.actor, SoulDom.el("span", "text-[11px] text-slate-500", "from"), this.since,
      SoulDom.el("span", "text-[11px] text-slate-500", "to"), this.until,
      SoulDom.button("Refresh", () => this.reload()), auto.wrap);
    this.form.append(row1, row2);
    this.summary = SoulDom.el("p", "text-[11px] text-slate-500");
    this.list = SoulDom.el("div", "rounded-lg border border-slate-800 bg-slate-900 divide-y divide-slate-800 text-xs");
    this.pager = SoulDom.el("div", "flex items-center justify-between gap-2");
    this.root.replaceChildren(this.form, this.summary, this.list, this.pager, this.keeping.box);
  }

  async loadActions() {
    const counts = await SoulApi.get("audit/actions");
    const chosen = this.action.value;
    this.action.replaceChildren(new Option("All actions", ""), new Option("Refusals only", "*.refused"));
    for (const [name, n] of Object.entries(counts).sort()) this.action.appendChild(new Option(`${name} (${n})`, name));
    this.action.value = chosen;
  }

  params() {
    const query = new URLSearchParams({ limit: String(SOUL_AUDIT_PAGE) });
    if (this.text.value.trim()) query.set("text", this.text.value.trim());
    if (this.action.value) query.set("action", this.action.value);
    if (this.actor.value.trim()) query.set("actor", this.actor.value.trim());
    if (this.since.value) query.set("since", new Date(`${this.since.value}T00:00:00`).toISOString());
    if (this.until.value) { // to the end of that day
      const end = new Date(`${this.until.value}T00:00:00`);
      end.setDate(end.getDate() + 1);
      query.set("until", end.toISOString());
    }
    if (this.before) query.set("before", String(this.before));
    return query;
  }

  async first() {
    this.cursors = [];
    this.before = null;
    await this.reload();
  }

  async reload() {
    const page = await SoulApi.get(`audit?${this.params()}`);
    const rows = page.events.map((e) => this.row(e));
    this.list.replaceChildren(...(rows.length ? rows : [SoulDom.el("p", "px-3 py-2 text-slate-500", "Nothing matches.")]));
    const start = this.cursors.length * SOUL_AUDIT_PAGE;
    this.summary.textContent = page.total
      ? `${page.total.toLocaleString()} matching · showing ${start + 1}–${start + page.events.length}, newest first`
      : "";
    const newer = SoulDom.button("← Newer", async () => { this.before = this.cursors.pop() ?? null; await this.reload(); });
    const older = SoulDom.button("Older →", async () => { this.cursors.push(this.before); this.before = page.next_before; await this.reload(); });
    newer.disabled = !this.cursors.length;
    older.disabled = !page.next_before;
    this.pager.replaceChildren(newer, older);
  }

  /* A simple row; the details open in the side panel. */
  row(event) {
    const refused = event.action.endsWith(".refused");
    const row = SoulDom.el("button", "flex w-full flex-wrap gap-x-3 px-3 py-2 text-left hover:bg-slate-800/60 transition-colors");
    row.type = "button";
    row.append(
      SoulDom.el("span", "text-slate-500", SoulDom.time(event.at)),
      SoulDom.el("span", "text-slate-300", event.actor),
      SoulDom.el("span", `font-mono ${refused ? "text-red-400" : "text-brand-500"}`, event.action),
      SoulDom.el("span", "min-w-0 truncate text-slate-400", event.target),
    );
    row.addEventListener("click", () => SoulAuditPanel.open(event));
    return row;
  }

  autoRefresh(on) {
    clearInterval(this.timer);
    this.timer = on ? setInterval(() => {
      const view = document.getElementById("soul-view-audit");
      if (!document.hidden && !view.classList.contains("hidden") && !this.before) this.reload().catch(() => {}); // the newest page only
    }, SOUL_AUDIT_REFRESH_MS) : null;
  }
}

/* One entry in full, in the side panel (soul_side_panel.js), with its workflow's whole trail below: every entry of
   that workflow, its triggers and its runs (Soul's /api/audit/trail). Text only: nothing from the log is read as HTML. */
class SoulAuditPanel {
  static open(event) {
    const refused = event.action.endsWith(".refused");
    const facts = SoulSidePanel.facts([
      ["When", new Date(event.at).toLocaleString()], ["Who", event.actor], ["To", event.target || "—"],
    ]);
    const details = Object.entries(event.detail || {});
    const detailBox = details.length
      ? SoulSidePanel.facts(details.map(([k, v]) => [k, typeof v === "object" && v !== null ? JSON.stringify(v, null, 2) : String(v)]))
      : SoulDom.el("p", "text-xs text-slate-500", "No details.");
    const trailHead = SoulDom.el("p", "text-xs font-medium text-slate-300", "The workflow's trail");
    const trailBox = SoulDom.el("div", "space-y-1");
    trailBox.appendChild(SoulDom.el("p", "text-xs text-slate-500", "Loading…"));
    const chain = SoulSidePanel.facts([["Entry", `#${event.seq}`], ["Id", event.id], ["Hash", event.hash], ["Previous hash", event.prev_hash]]);
    SoulSidePanel.open("34rem", event.action, [facts, SoulDom.el("p", "text-xs font-medium text-slate-300", "Details"), detailBox,
      trailHead, trailBox, SoulDom.el("p", "text-xs font-medium text-slate-300", "In the chain"), chain], refused ? "text-red-400" : "text-brand-400");
    SoulApi.get(`audit/trail?seq=${event.seq}`)
      .then((trail) => SoulAuditPanel.trail(trail, event, trailHead, trailBox))
      .catch((error) => trailBox.replaceChildren(SoulDom.el("p", "text-xs text-warning-400", `The trail couldn't be loaded: ${error.message}`)));
  }

  /* Newest first; this entry is marked, and a click opens another entry here. */
  static trail(trail, event, head, box) {
    head.textContent = trail.workflow ? `Workflow "${trail.workflow}": its whole trail` : "Related entries";
    const notes = [];
    if (trail.workflow) notes.push(`${trail.events.length} entries · ${trail.runs} run${trail.runs === 1 ? "" : "s"}`);
    else notes.push("Not about a workflow: this entry, and its run's entries if it has one.");
    if (trail.more_runs) notes.push("only the newest 50 runs' entries are shown");
    const list = SoulDom.el("div", "rounded-md border border-slate-800 divide-y divide-slate-800 text-[11px]");
    for (const e of trail.events) {
      const here = e.seq === event.seq;
      const row = SoulDom.el("button", `flex w-full flex-wrap gap-x-2 px-2 py-1.5 text-left transition-colors ${here ? "bg-slate-800" : "hover:bg-slate-800/60"}`);
      row.type = "button";
      row.title = here ? "This entry" : "Open this entry";
      row.append(
        SoulDom.el("span", "text-slate-500", SoulDom.time(e.at)),
        SoulDom.el("span", `font-mono ${e.action.endsWith(".refused") ? "text-red-400" : "text-brand-500"}`, e.action),
        SoulDom.el("span", "text-slate-300", e.actor),
        SoulDom.el("span", "min-w-0 truncate text-slate-400", e.target),
      );
      if (!here) row.addEventListener("click", () => SoulAuditPanel.open(e));
      list.appendChild(row);
    }
    box.replaceChildren(SoulDom.el("p", "text-[11px] text-slate-500", notes.join(" · ")), list);
  }
}
