/* Soul > Workflows > Form: a step's "Repeat for each" (for_each) and "Run only when" (when) fields. They write into
   the step object like the rest of the form. Soul's engine: app/engine/conditions.py and executor.py. */

const SOUL_CONDITION_OPS = [
  ["equals", "equals"], ["not_equals", "is not"], ["contains", "contains"], ["not_contains", "doesn't contain"],
  ["starts_with", "starts with"], ["greater_than", "is more than"], ["less_than", "is less than"],
  ["is_empty", "is empty"], ["not_empty", "is not empty"], ["is_true", "is true"], ["is_false", "is false"],
];
const SOUL_NO_OPERAND = ["is_empty", "not_empty", "is_true", "is_false"];

const SOUL_LOGIC_HELP = {
  for_each: [
    "Runs this step once for each item of a list, like the messages an earlier step found: {{ steps.read.output.value.messages }}.",
    "Inside the step, {{ item }} is the current item ({{ item.text }}, {{ item.user }}…) and {{ index }} its place, from 0.",
    "The step's result is the list of each item's result. Each item is saved as it finishes, so a retry goes on from where it stopped. At most 100 items unless max_items says more (in JSON).",
    "Going over a loop whose results are lists (the messages of each channel)? Make them one list: {\"$flatten\": \"{{ steps.read.output }}\"}.",
  ],
  when: [
    "The step runs only if this holds; otherwise it's skipped and its result is empty.",
    "Compare a value from the input or an earlier step ({{ steps.find.output.count }}), or in a loop the current item ({{ item.text }}), with a fixed value. Text compares ignore upper and lower case; a list compares by its length.",
    "With Repeat for each, the condition is checked for every item: only matching items run.",
  ],
};

class SoulStepLogic {
  static fields(step) {
    const box = SoulDom.el("div", "rounded-md border border-slate-800 px-2.5 py-2 space-y-2");
    box.appendChild(SoulDom.el("p", "text-[11px] font-medium text-slate-400", "Loop and condition (optional)"));
    const shown = typeof step.for_each === "object" && step.for_each ? JSON.stringify(step.for_each) : step.for_each || "";
    const loop = SoulDom.input("Repeat for each", { value: shown, placeholder: "{{ steps.read.output.value }}" });
    loop.field.addEventListener("input", () => {
      const text = loop.field.value.trim();
      if (!text) { delete step.for_each; return; }
      try { step.for_each = text.startsWith("{\"") ? JSON.parse(text) : text; } catch { step.for_each = text; } // {"$flatten": …}
    });
    box.append(SoulWorkflowForm.tip(loop.wrap, "Repeat for each", SOUL_LOGIC_HELP.for_each), SoulStepLogic.when(step));
    return box;
  }

  /* One or more conditions; with more than one, all of them or any of them. */
  static when(step) {
    const wrap = SoulWorkflowForm.tip(SoulDom.el("div", "block text-xs text-slate-400", "Run only when"), "Run only when", SOUL_LOGIC_HELP.when);
    const group = step.when?.all ? "all" : step.when?.any ? "any" : "all";
    let rows = step.when ? (step.when.all || step.when.any || [step.when]) : [];
    rows = rows.map((row) => ({ ...row }));
    const list = SoulDom.el("div", "mt-1 space-y-1.5");
    const mode = SoulDom.el("select", "rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-xs text-slate-300");
    mode.append(new Option("all of these hold", "all"), new Option("any of these holds", "any"));
    mode.value = group;
    const save = () => {
      const kept = rows.filter((r) => String(r.value ?? "").trim());
      if (!kept.length) delete step.when;
      else if (kept.length === 1) step.when = kept[0];
      else step.when = { [mode.value]: kept };
    };
    mode.addEventListener("change", save);
    const otherwise = SoulStepLogic.whenNot(step);
    const draw = () => {
      list.replaceChildren(...rows.map((row, i) => SoulStepLogic.row(row, () => { rows.splice(i, 1); save(); draw(); }, save)));
      if (rows.length > 1) list.prepend(mode);
      otherwise.classList.toggle("hidden", !rows.length);
    };
    const add = SoulDom.el("button", "text-[11px] text-brand-400 hover:text-brand-300", "+ Add a condition");
    add.type = "button";
    add.addEventListener("click", () => { rows.push({ value: "", op: "equals", to: "" }); draw(); });
    draw();
    wrap.append(list, add, otherwise);
    return wrap;
  }

  /* What follows a step whose condition didn't hold (when_not): the next steps still run, or its branch stops. */
  static whenNot(step) {
    const line = SoulDom.el("label", "mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400", "If not:");
    const select = SoulDom.el("select", "rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-xs text-slate-300");
    select.append(new Option("continue with the next steps", "continue"), new Option("skip the rest of this branch", "skip_branch"));
    select.value = step.when_not || "continue";
    select.title = "Skip the rest of this branch: the steps after this one are skipped too (outside branches: the rest of the workflow). A merge still runs if another of its branches ran.";
    select.addEventListener("change", () => { if (select.value === "continue") delete step.when_not; else step.when_not = select.value; });
    line.appendChild(select);
    return line;
  }

  static row(row, remove, save) {
    const line = SoulDom.el("div", "grid grid-cols-[1fr_auto_1fr_auto] items-center gap-1.5");
    const css = "w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100";
    const value = SoulDom.el("input", css);
    value.placeholder = "{{ item.text }}";
    value.value = typeof row.value === "string" ? row.value : JSON.stringify(row.value ?? "");
    const op = SoulDom.el("select", "rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-xs text-slate-300");
    for (const [key, label] of SOUL_CONDITION_OPS) op.appendChild(new Option(label, key));
    op.value = row.op || "not_empty";
    const to = SoulDom.el("input", css);
    to.placeholder = "urgent";
    to.value = row.to ?? "";
    const showTo = () => { to.style.visibility = SOUL_NO_OPERAND.includes(op.value) ? "hidden" : "visible"; };
    const write = () => {
      row.value = value.value;
      row.op = op.value;
      if (SOUL_NO_OPERAND.includes(op.value)) delete row.to; else row.to = to.value;
      showTo();
      save();
    };
    for (const field of [value, to]) field.addEventListener("input", write);
    op.addEventListener("change", write);
    showTo();
    const del = SoulDom.el("button", "rounded px-1.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200", "×");
    del.type = "button";
    del.title = "Remove this condition";
    del.addEventListener("click", remove);
    line.append(value, op, to, del);
    return line;
  }

  /* A step id: small letters, digits and _, and unique. Marks the field and says why; true when it's fine. */
  static idProblem(step, steps) {
    if (!/^[a-z][a-z0-9_]*$/.test(step.id || "")) return "the id may use small letters, digits and _ only, starting with a letter";
    return steps.filter((s) => s.id === step.id).length > 1 ? `another step has the id ${step.id}` : "";
  }

  static checkId(input, step, steps) {
    const problem = SoulStepLogic.idProblem(step, steps);
    input.field.classList.toggle("border-red-500", Boolean(problem));
    let note = input.wrap.querySelector(".soul-id-note");
    if (!note) {
      note = SoulDom.el("span", "soul-id-note mt-0.5 block text-[11px] text-red-400");
      input.wrap.appendChild(note);
    }
    note.textContent = problem;
    return !problem;
  }

  /* After a step is renamed: every {{ steps.<old>... }} in the other steps and the output now reads the new id. */
  static rename(steps, output, before, after) {
    const pattern = new RegExp(`(\\{\\{\\s*steps\\.)${before}(?=[.\\s}])`, "g");
    const swap = (value) => value === undefined ? value : JSON.parse(JSON.stringify(value).replace(pattern, `$1${after}`));
    for (const step of steps) {
      for (const key of ["with", "when", "for_each"]) if (step[key] !== undefined) step[key] = swap(step[key]);
      if (Array.isArray(step.after)) step.after = step.after.map((id) => (id === before ? after : id));
    }
    return swap(output);
  }

  /* What {{ item }} holds in a loop over a list action's result (its item_fields), for the step's hint. */
  static itemHint(step, steps, catalog) {
    const text = typeof step.for_each === "string" ? step.for_each : JSON.stringify(step.for_each || "");
    const found = /steps\.([a-z][a-z0-9_]*)\.output/.exec(text);
    const source = found && steps.find((s) => s.id === found[1]);
    const fields = source && catalog.actions.get(source.use)?.item_fields;
    return fields && Object.keys(fields).length ? `Each {{ item }} has: ${Object.keys(fields).join(", ")}` : "";
  }

  /* A step's action changed: fields the new action hasn't are set aside, not lost, and come back when the step
     returns to an action that has them (like "{{ input.topic }}" after trying another action). */
  static switchAction(step, params) {
    SoulStepLogic.setAside ||= new WeakMap();
    const kept = SoulStepLogic.setAside.get(step) || {};
    step.with ||= {};
    for (const key of Object.keys(step.with)) if (!(key in params)) { kept[key] = step.with[key]; delete step.with[key]; }
    for (const key of Object.keys(kept)) if (key in params && !(key in step.with)) { step.with[key] = kept[key]; delete kept[key]; }
    SoulStepLogic.setAside.set(step, kept);
  }

  /* A step's service changed (another account picker choice): the old service's action and fields are parked, and
     come back when the step returns to that service, so trying another account loses nothing. */
  static switchService(step, from, to, firstAction) {
    SoulStepLogic.parked ||= new WeakMap();
    SoulStepLogic.setAside ||= new WeakMap();
    const parked = SoulStepLogic.parked.get(step) || {};
    if (from) parked[from] = { use: step.use, with: step.with || {}, aside: SoulStepLogic.setAside.get(step) || {} };
    const back = parked[to];
    delete parked[to];
    step.use = back?.use || firstAction;
    step.with = back?.with || {};
    SoulStepLogic.setAside.set(step, back?.aside || {});
    SoulStepLogic.parked.set(step, parked);
  }
}
