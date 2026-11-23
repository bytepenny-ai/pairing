/* Soul > Workflows > Steps map: the workflow's steps as boxes in rows, a row per set of steps that can run together
   (soul_step_graph.js), with lines from each step to the ones after it. A click opens the step's own form card in the
   side panel, so it's edited exactly as in the Form view (same SoulWorkflowForm, same checks); every change redraws
   the map. Under each box: "+ Next" (a step right after it) and "+ Branch" (a step beside its next one). */

class SoulStepMap {
  constructor(form) {
    this.form = form;
    this.selected = null; // the step open in the side panel
    this.el = SoulDom.el("div", "space-y-3");
    this.canvas = SoulDom.el("div", "relative overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-4");
    form.render = () => this.redraw(); // the card's own changes (account, rename, remove, runs after…) redraw the map
    this.redraw();
    new ResizeObserver(() => this.lines()).observe(this.canvas);
  }

  redraw() {
    const form = this.form;
    form.invalid.clear();
    form.graph = new SoulStepGraph(form.steps);
    if (this.selected && !form.steps.includes(this.selected)) this.close();
    const rows = form.graph.levels().map((row) => {
      const line = SoulDom.el("div", "flex justify-center gap-6");
      line.append(...row.map((step) => this.node(step)));
      return line;
    });
    const stack = SoulDom.el("div", "relative z-10 flex min-w-max flex-col gap-10");
    stack.append(...rows);
    this.svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.svg.setAttribute("class", "pointer-events-none absolute left-0 top-0");
    this.canvas.replaceChildren(this.svg, stack);
    const add = SoulDom.button("+ Add a step", () => {
      const step = this.newStep();
      form.steps.push(step);
      this.open(step);
    });
    this.el.replaceChildren(this.canvas, add, SoulParamField.summary(form.steps), form.outputField());
    requestAnimationFrame(() => this.lines());
    if (this.selected) this.open(this.selected); // the card shows its new state (a rename, a new branch…)
  }

  /* One box: its id, action and marks; a click edits it. */
  node(step) {
    const form = this.form;
    const action = form.catalog.actions.get(step.use);
    const problem = !step.use ? "no action yet" : action && action.auth !== "none" && !step.connection ? "no account" : "";
    const parents = form.graph.parents.get(step.id) || [];
    const children = form.graph.children.get(step.id) || [];
    const marks = [
      step.for_each ? "↻ loop" : "",
      step.when ? (step.when_not === "skip_branch" ? "⑂ when · else skip branch" : "⑂ when") : "",
      parents.length > 1 ? `⇉ ${step.merge === "first" ? "first" : "all"}` : "",
      children.length > 1 ? `⇶ ${children.length} branches` : "",
    ].filter(Boolean);
    const wrap = SoulDom.el("div", "soul-map-node relative flex w-52 flex-col items-center gap-1"); // see watchOutside
    // one look for every box, unfinished ones too (their tag says what's missing); the open one only gets a thicker
    // accent border, never another background: in light themes the darker shades turn pale
    const box = SoulDom.el("button", "w-full rounded-lg border border-slate-700 bg-slate-900 py-2 pl-3 pr-6 text-left transition-colors hover:bg-slate-800");
    if (this.selected === step) box.classList.replace("border-slate-700", "border-brand-500"), box.classList.replace("border", "border-2");
    box.type = "button";
    box.dataset.step = step.id;
    box.title = problem ? `${step.id}: ${problem}` : `Edit ${step.id}`;
    box.append(SoulDom.el("p", "truncate text-sm font-semibold text-slate-100", step.id || "(no id)"),
      SoulDom.el("p", "truncate text-[11px] text-slate-300", action ? action.title : step.use || "choose an action"));
    if (marks.length || problem) {
      const row = SoulDom.el("div", "mt-1 flex flex-wrap gap-1");
      for (const mark of marks) row.appendChild(SoulDom.el("span", "rounded border border-slate-700 px-1.5 text-[10px] text-slate-300", mark));
      if (problem) row.appendChild(SoulDom.el("span", "rounded border border-red-500/50 px-1.5 text-[10px] text-red-400", problem));
      box.appendChild(row);
    }
    box.addEventListener("click", () => this.open(step));
    const remove = SoulDom.el("button", "absolute right-1 top-1 z-10 rounded px-1 text-xs leading-none text-slate-400 hover:bg-slate-700 hover:text-red-400", "×");
    remove.type = "button";
    remove.title = `Remove step ${step.id}`;
    remove.addEventListener("click", (event) => { event.stopPropagation(); this.remove(step); });
    const adds = SoulDom.el("div", "flex gap-3");
    adds.append(this.link("+ Next", "A new step right after this one", () => this.addNext(step)),
      this.link("+ Branch", "A new step that also runs after this one, at the same time as its next step", () => this.addBranch(step)));
    wrap.append(box, remove, adds);
    return wrap;
  }

  /* As the card's ×: the steps waiting for it wait for what it waited for instead. */
  remove(step) {
    if (this.form.steps.length > 1 && !confirm(`Remove step "${step.id}"?`)) return;
    SoulBranchFields.forget(this.form.steps, step, this.form.graph);
    this.form.steps.splice(this.form.steps.indexOf(step), 1);
    this.redraw();
  }

  link(label, title, onClick) {
    const link = SoulDom.el("button", "text-[11px] text-brand-400 hover:text-brand-300", label);
    link.type = "button";
    link.title = title;
    link.addEventListener("click", onClick);
    return link;
  }

  newStep(extra = {}) {
    let n = this.form.steps.length + 1;
    while (this.form.steps.some((s) => s.id === `step${n}`)) n += 1;
    return { id: `step${n}`, use: "", with: {}, ...extra };
  }

  /* Between this step and what came after it: those steps now come after the new one. */
  addNext(step) {
    const steps = this.form.steps;
    const fresh = this.newStep(); // right below it in the list, so it runs after it
    for (const other of steps) {
      if (Array.isArray(other.after) && other.after.includes(step.id)) other.after = other.after.map((id) => (id === step.id ? fresh.id : id));
    }
    steps.splice(steps.indexOf(step) + 1, 0, fresh);
    this.open(fresh);
  }

  addBranch(step) {
    const fresh = this.newStep({ after: [step.id] }); // at the end of the list, beside its next step
    this.form.steps.push(fresh);
    this.open(fresh);
  }

  /* The step's form card in the side panel (no backdrop: the map stays clickable). */
  open(step) {
    const first = this.selected !== step;
    this.selected = step;
    if (first) this.highlight();
    const card = this.form.card(step, this.form.steps.indexOf(step));
    const refresh = () => this.refreshNode(step);
    card.addEventListener("input", refresh);
    card.addEventListener("change", refresh);
    const scroll = document.getElementById("soul-side-panel")?.scrollTop || 0;
    const panel = SoulSidePanel.open("36rem", `Step: ${step.id || "(no id)"}`, [card]);
    document.getElementById("soul-side-backdrop")?.remove();
    const closed = () => { this.selected = null; this.highlight(); this.stopWatching(); };
    this.watchOutside();
    panel.querySelector("button[title='Close']")?.addEventListener("click", closed); // × or Esc: nothing stays marked
    panel.addEventListener("keydown", (e) => { if (e.key === "Escape") closed(); });
    if (!first) panel.scrollTop = scroll;
    if (!this.form.graph.parents.has(step.id) || !document.querySelector(`[data-step="${CSS.escape(step.id)}"]`)) this.redraw();
  }

  close() {
    this.selected = null;
    this.stopWatching();
    SoulSidePanel.close();
  }

  /* A click outside the panel closes it; the map's boxes (and their links) act on their own step instead, and a
     help window opened from the panel counts as inside. */
  watchOutside() {
    if (this.outside) return;
    this.outside = (event) => {
      const panel = document.getElementById("soul-side-panel");
      const target = event.target;
      if (!panel || panel.contains(target) || SoulConnectorHelp.current?.panel.contains(target)) return;
      if (target.closest?.(".soul-map-node")) return;
      this.close();
      this.highlight();
    };
    document.addEventListener("mousedown", this.outside);
  }

  stopWatching() {
    if (this.outside) document.removeEventListener("mousedown", this.outside);
    this.outside = null;
  }

  /* A field typed in the panel: just that box's text changes (the whole map redraws on bigger changes). */
  refreshNode(step) {
    const old = this.canvas.querySelector(`[data-step="${CSS.escape(step.id)}"]`)?.parentElement;
    if (old) old.replaceWith(this.node(step));
  }

  highlight() {
    for (const box of this.canvas.querySelectorAll("[data-step]")) {
      const on = box.dataset.step === this.selected?.id;
      box.classList.toggle("border-brand-500", on);
      box.classList.toggle("border-slate-700", !on);
      box.classList.toggle("border-2", on);
      box.classList.toggle("border", !on);
    }
  }

  /* Lines from each step to the ones after it, from the bottom of one box to the top of the next. */
  lines() {
    if (!this.svg) return;
    const base = this.canvas.getBoundingClientRect();
    const left = base.left - this.canvas.scrollLeft;
    this.svg.setAttribute("width", String(this.canvas.scrollWidth));
    this.svg.setAttribute("height", String(this.canvas.scrollHeight));
    const paths = [];
    for (const [child, parents] of this.form.graph.parents) {
      const to = this.canvas.querySelector(`[data-step="${CSS.escape(child)}"]`)?.getBoundingClientRect();
      for (const parent of parents) {
        const from = this.canvas.querySelector(`[data-step="${CSS.escape(parent)}"]`)?.parentElement.getBoundingClientRect();
        if (!from || !to) continue;
        const x1 = from.left + from.width / 2 - left, y1 = from.bottom - base.top + 2;
        const x2 = to.left + to.width / 2 - left, y2 = to.top - base.top - 2;
        const mid = (y1 + y2) / 2;
        paths.push(`<path d="M${x1},${y1} C${x1},${mid} ${x2},${mid} ${x2},${y2}" fill="none" stroke="currentColor" stroke-width="1.5"/>`
          + `<path d="M${x2 - 4},${y2 - 6} L${x2},${y2} L${x2 + 4},${y2 - 6}" fill="none" stroke="currentColor" stroke-width="1.5"/>`);
      }
    }
    this.svg.setAttribute("class", "pointer-events-none absolute left-0 top-0 text-slate-500");
    this.svg.innerHTML = paths.join(""); // numbers only: no text from the workflow
  }
}
