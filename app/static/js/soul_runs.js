/* Soul > Runs (and Automations > My runs): search and filter runs a page at a time (Soul's runs/search, newest first;
   a user's own runs only on the Automations page). A run opens in the side panel step by step, with each step's input,
   output and error; admins can replay it from any step (earlier results are kept, that step and the later ones run
   again), delete it, or delete every finished run the filters match. */

const SOUL_RUN_PAGE = 50;
const SOUL_RUN_FINISHED = ["succeeded", "failed", "cancelled"];
const SOUL_RUN_STATUSES = ["queued", "running", "waiting", "succeeded", "failed", "cancelled"];

class SoulRuns {
  constructor(listId = "soul-run-list", canReplay = true) {
    this.canReplay = canReplay; // admins: replay, and filter by who started a run; users see their own runs only
    this.root = document.getElementById(listId);
    this.cursors = [];
    this.before = null;
  }

  async load(openId) {
    if (!this.form) await this.build();
    await this.reload();
    if (openId) await this.open(openId);
  }

  async build() {
    const css = "rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100";
    const [workflows, users] = await Promise.all([
      SoulApi.get(this.canReplay ? "workflows" : "automations").catch(() => []),
      this.canReplay ? api("/api/settings/users").catch(() => []) : [],
    ]);
    this.names = Object.fromEntries(users.map((u) => [u.id, u.username]));
    this.text = SoulDom.el("input", `${css} min-w-0 flex-1`);
    this.text.placeholder = "Search: a run's id, or words in its error";
    this.status = SoulRuns.select(css, "Any status", SOUL_RUN_STATUSES.map((s) => [s, s]));
    this.workflow = SoulRuns.select(css, "Every workflow", workflows.map((w) => [w.workflow_name, w.title || w.workflow_name]));
    this.who = this.canReplay ? SoulRuns.select(css, "Anyone", users.map((u) => [u.id, u.username])) : null;
    this.since = SoulDom.el("input", css);
    this.until = SoulDom.el("input", css);
    for (const [field, title] of [[this.since, "From (inclusive)"], [this.until, "To (inclusive)"]]) {
      field.type = "date";
      field.title = title;
    }
    const search = () => this.first().catch((error) => SoulDom.error(error.message));
    this.text.addEventListener("keydown", (e) => { if (e.key === "Enter") search(); });
    for (const field of [this.status, this.workflow, this.who, this.since, this.until].filter(Boolean)) field.addEventListener("change", search);
    this.form = SoulDom.el("div", "space-y-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-3");
    const row1 = SoulDom.el("div", "flex flex-wrap gap-2");
    row1.append(this.text, SoulDom.button("Search", () => this.first(), "primary"), SoulDom.button("Clear", () => {
      for (const field of [this.text, this.since, this.until]) field.value = "";
      for (const field of [this.status, this.workflow, this.who].filter(Boolean)) field.value = "";
      return this.first();
    }));
    const row2 = SoulDom.el("div", "flex flex-wrap items-center gap-2");
    row2.append(this.status, this.workflow, ...(this.who ? [this.who] : []), SoulDom.el("span", "text-[11px] text-slate-500", "from"),
      this.since, SoulDom.el("span", "text-[11px] text-slate-500", "to"), this.until, SoulDom.button("Refresh", () => this.reload()));
    if (this.canReplay) row2.appendChild(SoulDom.button("Delete these runs", () => this.clear(), "danger"));
    this.form.append(row1, row2);
    this.summary = SoulDom.el("p", "text-[11px] text-slate-500");
    this.list = SoulDom.el("div", "space-y-1");
    this.pager = SoulDom.el("div", "pt-5 flex items-center justify-between gap-2"); // padding: the list's space-y-1 overrides a margin
    this.root.replaceChildren(this.form, this.summary, this.list, this.pager);
    this.autoRefresh();
  }

  /* Every 15 s the first page reloads, so new runs and status changes show by themselves. Only while the list is
     on screen and on its newest page (an older page would shift under the reader). */
  autoRefresh() {
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      const shown = this.root.offsetParent !== null && document.visibilityState === "visible";
      if (shown && !this.cursors.length && !this.before) this.reload().catch(() => {});
    }, 15000);
  }

  static select(css, all, options) {
    const select = SoulDom.el("select", css);
    select.append(new Option(all, ""), ...options.map(([value, label]) => new Option(label, value)));
    return select;
  }

  /* The filters that are set, as Soul's field names. */
  filters() {
    const set = {};
    if (this.text.value.trim()) set.text = this.text.value.trim();
    if (this.status.value) set.status = this.status.value;
    if (this.workflow.value) set.workflow = this.workflow.value;
    if (this.who?.value) set.started_by = this.who.value;
    if (this.since.value) set.since = new Date(`${this.since.value}T00:00:00`).toISOString();
    if (this.until.value) {
      const end = new Date(`${this.until.value}T00:00:00`);
      end.setDate(end.getDate() + 1); // to the end of that day
      set.until = end.toISOString();
    }
    return set;
  }

  params() {
    const query = new URLSearchParams({ limit: String(SOUL_RUN_PAGE), ...this.filters() });
    if (this.before) query.set("before", this.before);
    return query;
  }

  /* Admins: delete every finished run the filters match (all finished runs when none is set). */
  async clear() {
    const filtered = Object.keys(this.filters()).length;
    const question = filtered
      ? "Delete the finished runs that match these filters? Runs still going are kept. This can't be undone."
      : "Delete ALL finished runs? Runs still going are kept. This can't be undone.";
    if (!confirm(question)) return;
    const { deleted } = await SoulApi.post("runs/clear", this.filters());
    SoulDom.notice(`Deleted ${deleted.toLocaleString()} run${deleted === 1 ? "" : "s"}.`);
    await this.first();
  }

  async first() {
    this.cursors = [];
    this.before = null;
    await this.reload();
  }

  async reload() {
    const page = await SoulApi.get(`runs/search?${this.params()}`);
    const rows = page.runs.map((r) => this.row(r));
    this.list.replaceChildren(...(rows.length ? rows : [SoulDom.el("p", "text-xs text-slate-500", "No runs match.")]));
    const start = this.cursors.length * SOUL_RUN_PAGE;
    this.summary.textContent = page.total
      ? `${page.total.toLocaleString()} matching · showing ${start + 1}–${start + page.runs.length}, newest first` +
        (start ? "" : ` · updated ${new Date().toLocaleTimeString()}, every 15 s`) : "";
    const newer = SoulDom.button("← Newer", async () => { this.before = this.cursors.pop() ?? null; await this.reload(); });
    const older = SoulDom.button("Older →", async () => { this.cursors.push(this.before); this.before = page.next_before; await this.reload(); });
    newer.disabled = !this.cursors.length;
    older.disabled = !page.next_before;
    this.pager.replaceChildren(newer, older);
  }

  row(run) {
    const row = SoulDom.el("button", "w-full flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900 px-4 py-2 text-left hover:bg-slate-800");
    row.type = "button";
    const text = SoulDom.el("div", "min-w-0");
    const who = run.started_by ? ` · by ${this.names?.[run.started_by] || "a user"}` : "";
    text.append(
      SoulDom.el("p", "text-xs text-slate-200 truncate", `${run.workflow} · v${run.version}`),
      SoulDom.el("p", "text-[11px] text-slate-500 truncate", `${SoulDom.time(run.created_at)}${who}${run.error ? " · " + run.error : ""}`),
    );
    row.append(text, SoulDom.statusChip(run.status));
    row.addEventListener("click", () => this.open(run.id).catch((e) => SoulDom.error(e.message)));
    return row;
  }

  /* The run in the side panel, wider than an audit entry's: its input, steps and output. */
  async open(runId) {
    const detail = await SoulApi.get(`runs/${runId}`);
    const { run, steps } = detail;
    if (this.canReplay && typeof SoulWorkflowForm !== "undefined") await SoulWorkflowForm.catalog().catch(() => null); // action names
    const parts = [
      SoulDom.statusChip(run.status),
      SoulRunSummary.build(detail, this.names?.[run.started_by]), // what happened, in plain words
      SoulSidePanel.facts([["Run", run.id], ["Started", SoulDom.time(run.started_at)], ["Finished", SoulDom.time(run.finished_at)]]),
    ];
    if (run.error) parts.push(SoulDom.el("p", "text-xs text-warning-400 break-words", run.error));
    parts.push(SoulDom.el("p", "text-xs text-slate-400", "Input"), SoulDom.json(run.input));
    for (const step of steps) parts.push(this.step(run, step));
    if (run.output !== null) parts.push(SoulDom.el("p", "text-xs text-slate-400", "Output"), SoulDom.json(run.output));
    if (this.canReplay && SOUL_RUN_FINISHED.includes(run.status)) {
      parts.push(SoulDom.button("Delete this run", async () => {
        if (!confirm("Delete this run with its steps and results? This can't be undone.")) return;
        await SoulApi.del(`runs/${run.id}`);
        SoulSidePanel.close();
        await this.reload();
      }, "danger"));
    }
    const result = SoulRuns.result(run.output);
    if (result) parts.splice(2, 0, result); // right under the summary
    SoulSidePanel.open("40rem", "Run", parts);
  }

  /* A text result as Markdown (titles, lists, bold, links), like chat replies: marked, then DOMPurify, since a
     workflow's output may hold any text. Plain text where those libraries aren't loaded. */
  static markdown(text) {
    if (typeof marked === "undefined" || typeof DOMPurify === "undefined") {
      return SoulDom.el("div", "whitespace-pre-wrap break-words text-xs text-slate-300", text);
    }
    const box = SoulDom.el("div", "markdown-body text-sm text-slate-300");
    box.innerHTML = DOMPurify.sanitize(marked.parse(text));
    box.querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
    if (typeof detectTextDirection === "function") box.dir = detectTextDirection(text);
    return box;
  }

  /* The run's text results (like a digest) as Markdown; the raw JSON stays under Output. */
  static result(output) {
    const texts = Object.entries(output || {}).filter(([, v]) => typeof v === "string" && v.trim());
    if (!texts.length) return null;
    const box = SoulDom.el("div", "space-y-2 rounded-md border border-emerald-500/30 bg-slate-950/60 px-3 py-2");
    for (const [name, text] of texts) {
      box.append(SoulDom.el("p", "text-xs font-medium text-slate-200", `Result: ${name}`), SoulRuns.markdown(text));
    }
    return box;
  }

  step(run, step) {
    const box = SoulDom.el("details", "rounded-md border border-slate-800 px-3 py-2");
    const summary = SoulDom.el("summary", "flex cursor-pointer items-center justify-between gap-3 text-xs text-slate-300");
    summary.append(SoulDom.el("span", "font-mono", `${step.step_key} · attempt ${step.attempt}`), SoulDom.statusChip(step.status));
    box.append(summary, SoulDom.el("p", "mt-2 text-[11px] text-slate-500", "Input"), SoulDom.json(step.input));
    if (step.output !== null) box.append(SoulDom.el("p", "text-[11px] text-slate-500", "Output"), SoulDom.json(step.output));
    if (step.error) box.appendChild(SoulDom.el("p", "text-xs text-red-400 break-words", step.error));
    if (this.canReplay && SOUL_RUN_FINISHED.includes(run.status)) {
      box.appendChild(SoulDom.button("Replay from this step", async () => {
        await SoulApi.post(`runs/${run.id}/replay`, { from_step: step.step_key });
        await this.reload();
        await this.open(run.id);
      }));
    }
    return box;
  }
}
