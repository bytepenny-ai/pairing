/* Soul > Workflows > Form: a step's place in the tree (plans/branches.md). "Runs after" picks the steps it waits for
   (by default the one above); a step with more than one next step gets a "Branches" box, a step that waits for more
   than one gets "Merge". They write `after`, `branches` and `merge` into the step, like the rest of the form. */

const SOUL_BRANCH_HELP = {
  after: [
    "The steps this one waits for. By default the step right above it, so the steps run one after another.",
    "Pick the same step for two steps and they become branches: both start once it's done and run at the same time.",
    "Pick two or more steps and this one is a merge: it starts when they're done and can read each one's result.",
    "Pick none and it starts with the run, beside the steps above.",
  ],
  branches: [
    "This step has more than one next step: they're branches and run at the same time.",
    "At once: how many branch steps may run together (services and AI models have rate limits).",
    "A branch step that fails is tried again every so many seconds, up to the number of retries; the other branches keep going. Then the run fails, once they're done.",
  ],
  merge: [
    "This step waits for more than one step.",
    "Wait for all: it starts when every one of them is done. Go on with the first: it starts with the first one that finishes (the others still finish, and read as empty here).",
  ],
};

class SoulBranchFields {
  /* "Runs after": a chip per step above it. */
  static runsAfter(form, step, index) {
    const earlier = form.steps.slice(0, index).filter((s) => s.id);
    if (!earlier.length) return null;
    const above = earlier[earlier.length - 1].id;
    const chosen = new Set(Array.isArray(step.after) ? step.after : [above]);
    const wrap = SoulWorkflowForm.tip(SoulDom.el("div", "block text-xs text-slate-400", "Runs after"), "Runs after", SOUL_BRANCH_HELP.after);
    const chips = SoulDom.el("div", "mt-1 flex flex-wrap gap-1");
    for (const other of earlier) {
      const on = chosen.has(other.id);
      // the page's own button styles (soul_ui.js): already built by Tailwind, and they follow the theme
      const chip = SoulDom.el("button", on
        ? "rounded-md bg-brand-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-brand-500"
        : "rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800", other.id);
      chip.type = "button";
      chip.setAttribute("aria-pressed", String(on));
      chip.addEventListener("click", () => {
        if (on) chosen.delete(other.id); else chosen.add(other.id);
        const list = earlier.map((s) => s.id).filter((id) => chosen.has(id));
        if (list.length === 1 && list[0] === above) delete step.after; else step.after = list; // the default stays implicit
        if (list.length < 2) delete step.merge;
        form.render();
      });
      chips.appendChild(chip);
    }
    wrap.appendChild(chips);
    if (!chosen.size) wrap.appendChild(SoulDom.el("p", "mt-1 text-[11px] text-slate-500", "Starts with the run, beside the steps above."));
    return wrap;
  }

  /* On a step with more than one next step: how its branches run. */
  static branches(form, step, graph) {
    const next = graph.children.get(step.id) || [];
    if (next.length < 2) return null;
    const box = SoulDom.el("div", "rounded-md border border-sky-500/30 px-2.5 py-2 space-y-2");
    box.appendChild(SoulWorkflowForm.tip(SoulDom.el("div", "text-[11px] font-medium text-sky-300",
      "Branches: these run at the same time"), "Branches", SOUL_BRANCH_HELP.branches));
    const list = SoulDom.el("div", "flex flex-wrap gap-1.5");
    for (const id of next) {
      const item = SoulDom.el("span", "inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-0.5 text-xs text-slate-300", id);
      const head = form.steps.find((s) => s.id === id);
      if (SoulBranchFields.added(head, graph)) { // the main line (the step right below) isn't removed from here
        const drop = SoulDom.el("button", "rounded px-1 text-red-400 hover:bg-slate-800", "×");
        drop.type = "button";
        drop.title = `Remove the branch that starts with ${id}`;
        drop.addEventListener("click", () => SoulBranchFields.dropBranch(form, head, graph));
        item.appendChild(drop);
      }
      list.appendChild(item);
    }
    box.appendChild(list);
    const row = SoulDom.el("div", "grid grid-cols-3 gap-2");
    const fields = [["at_once", "At once", 4], ["retry_every_seconds", "Retry every (s)", 60], ["max_retries", "Retries", 5]];
    for (const [key, label, fallback] of fields) {
      const input = SoulDom.input(label, { type: "number", value: String(step.branches?.[key] ?? fallback) });
      input.field.min = key === "at_once" ? "1" : "0";
      input.field.addEventListener("input", () => {
        const n = Number(input.field.value);
        if (input.field.value === "" || Number.isNaN(n)) return;
        step.branches = { ...(step.branches || {}), [key]: n };
      });
      row.appendChild(input.wrap);
    }
    box.appendChild(row);
    return box;
  }

  /* On a step that waits for more than one: wait for all, or go on with the first. */
  static merge(step) {
    if (!Array.isArray(step.after) || step.after.length < 2) return null;
    const wrap = SoulWorkflowForm.tip(SoulDom.el("label", "block text-xs text-slate-400", "Merge"), "Merge", SOUL_BRANCH_HELP.merge);
    const select = SoulDom.el("select", "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200");
    select.append(new Option(`Wait for all: ${step.after.join(", ")}`, "all"), new Option("Go on with the first one that finishes", "first"));
    select.value = step.merge || "all";
    select.addEventListener("change", () => { if (select.value === "all") delete step.merge; else step.merge = select.value; });
    wrap.appendChild(select);
    return wrap;
  }

  /* "+ Add a branch": a new step that runs after this one, beside its next step (added at the end of the list). */
  static addBranch(form, step) {
    const button = SoulDom.el("button", "text-[11px] text-brand-400 hover:text-brand-300", "+ Add a branch");
    button.type = "button";
    button.title = "A new step that also runs after this one, at the same time as its next step";
    button.addEventListener("click", () => {
      let n = form.steps.length + 1;
      while (form.steps.some((s) => s.id === `step${n}`)) n += 1;
      form.steps.push({ id: `step${n}`, use: "", with: {}, after: [step.id] });
      form.render();
    });
    return button;
  }

  /* "× Remove this branch", on a step that starts one (its step has other next steps too): it goes, with every step
     that comes only after it. A merge that also waits for another branch stays, and stops waiting for this one. */
  static removeBranch(form, step, graph) {
    if (!SoulBranchFields.added(step, graph)) return null;
    const button = SoulDom.el("button", "text-[11px] text-red-400 hover:text-red-300", "× Remove this branch");
    button.type = "button";
    button.addEventListener("click", () => SoulBranchFields.dropBranch(form, step, graph));
    return button;
  }

  /* A branch made beside the main line: its step names what it runs after (the main line's next step doesn't),
     and that step has other next steps too. */
  static added(step, graph) {
    const parents = Array.isArray(step?.after) ? step.after : [];
    return parents.length === 1 && (graph.children.get(parents[0]) || []).length > 1;
  }

  static dropBranch(form, step, graph) {
    const gone = new Set([step.id]);
    for (const other of form.steps) { // list order: a step's parents come first
      const own = graph.parents.get(other.id) || [];
      if (!gone.has(other.id) && own.length && own.every((id) => gone.has(id))) gone.add(other.id);
    }
    if (!confirm(`Remove this branch: ${[...gone].join(", ")}?`)) return;
    for (const id of [...gone].reverse()) {
      const removed = form.steps.find((s) => s.id === id);
      SoulBranchFields.forget(form.steps, removed, new SoulStepGraph(form.steps));
      form.steps.splice(form.steps.indexOf(removed), 1);
    }
    form.render();
  }

  /* A step is removed: the steps waiting for it wait for what it waited for instead. */
  static forget(steps, removed, graph) {
    const instead = graph.parents.get(removed.id) || [];
    for (const step of steps) {
      if (!Array.isArray(step.after) || !step.after.includes(removed.id)) continue;
      step.after = [...new Set(step.after.flatMap((id) => (id === removed.id ? instead : [id])))];
      if (step.after.length < 2) delete step.merge;
    }
  }
}
