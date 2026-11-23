/* Soul > Workflows > Form: one field of a step (moved out of soul_workflow_form.js). A text field is either a fixed
   value, or "Ask each run": then whoever starts the run fills it in (a trigger's values, a user's Run form, the
   editor's test run values), and Soul stores it as {{ input.<name> }}, so nobody types braces. In longer text,
   "Insert a value asked each run" puts such a blank inside the text. */

const SOUL_ASKED = /^\s*\{\{\s*input\.([A-Za-z0-9_]+)\s*\}\}\s*$/;
const SOUL_ASKED_ANY = /\{\{\s*input\.([A-Za-z0-9_]+)/g;

class SoulParamField {
  constructor(form, step, name, spec, action) {
    Object.assign(this, { form, step, name, spec, action });
    const value = step.with[name];
    this.asJson = spec.type === "object" || spec.type === "array" || (value !== undefined && typeof value === "object");
    this.text = !this.asJson && !["number", "integer", "boolean"].includes(spec.type) // only text can be asked each run,
      && !form.constructor.fixedOnly; // and not in a trigger's poll: nobody is there to ask
    this.el = SoulDom.el("div");
    this.draw();
  }

  /* The names a definition asks each run, and which steps use each: {topic: ["stories", "digest"]}. */
  static asked(steps) {
    const used = {};
    for (const step of steps || []) {
      for (const match of JSON.stringify(step.with || {}).matchAll(SOUL_ASKED_ANY)) (used[match[1]] ||= new Set()).add(step.id);
    }
    return Object.fromEntries(Object.entries(used).map(([n, ids]) => [n, [...ids]]));
  }

  /* Where each asked value goes, step and field: {topic: ["stories › tag", "digest › task"]}. */
  static places(definition) {
    const places = {};
    for (const step of definition?.steps || []) {
      for (const [field, value] of Object.entries(step.with || {})) {
        for (const match of JSON.stringify(value).matchAll(SOUL_ASKED_ANY)) (places[match[1]] ||= new Set()).add(`${step.id} › ${field}`);
      }
    }
    return Object.fromEntries(Object.entries(places).map(([n, set]) => [n, [...set]]));
  }

  /* Above the steps, once: what Fixed and Ask each run mean, for someone who never saw this form. */
  static guide() {
    const box = SoulDom.el("div", "space-y-1 rounded-md border border-slate-700 bg-slate-950/60 px-3 py-2 text-[11px] text-slate-400");
    box.append(
      SoulDom.el("p", "text-xs font-medium text-slate-200", "Filling in a step's fields"),
      SoulDom.el("p", "", "Most fields have two choices at their right:"),
      SoulDom.el("p", "", "• Fixed: you type the value now, and every run uses it. Example: tag = ai, so every run reads the newest \"ai\" articles."),
      SoulDom.el("p", "", "• Ask each run: you leave the value open and give it a short name, like topic. Each time the workflow starts, whoever starts it fills it in: the trigger (in its settings), a user (in their Run form), or you (under Test run values, below). Use it when the value should change from run to run."),
      SoulDom.el("p", "", "Not sure? Choose Fixed."),
    );
    return box;
  }

  /* "Asked each run: topic (used by stories, digest)", under the steps. */
  static summary(steps) {
    const asked = Object.entries(SoulParamField.asked(steps)).map(([n, ids]) => `${n} (used by ${ids.join(", ")})`);
    return SoulDom.el("p", "text-[11px] text-slate-400", asked.length
      ? `Filled in when a run starts: ${asked.join(" · ")}. The trigger, the user, or your test run gives ${asked.length === 1 ? "it" : "them"}.`
      : "Every value is fixed: nothing needs filling in when a run starts.");
  }

  draw() {
    const value = this.step.with[this.name];
    const asked = typeof value === "string" && this.text ? value.match(SOUL_ASKED)?.[1] : null;
    if (this.action?.key === "agent.run" && this.name === "model" && this.form.catalog?.routes) return this.drawRoute();
    const label = `${this.name}${this.spec.required ? " *" : ""}`;
    const hint = this.spec.default !== undefined && this.spec.default !== null ? `default: ${JSON.stringify(this.spec.default)}` : "";
    const wrap = SoulDom.el("div", "block text-xs text-slate-400");
    const head = SoulDom.el("div", "flex flex-wrap items-center justify-between gap-2");
    head.appendChild(SoulDom.el("span", "", label));
    const fixed = asked ? null : this.fixedField(value, hint);
    if (this.text) {
      const side = SoulDom.el("div", "flex items-center gap-2");
      if (fixed) side.appendChild(this.insertLink(fixed.querySelector("input, textarea")));
      side.appendChild(this.modes(asked));
      head.appendChild(side);
    }
    wrap.append(head, asked ? this.askedField(asked) : fixed);
    this.el.replaceChildren(SoulWorkflowForm.tip(wrap, this.name, SoulWorkflowHelp.field(this.step, this.name, this.spec, this.action, this.asJson, hint)));
  }

  /* An AI step's model: a list of the AI gateway's routes (a route is a name for a model, its key and fallbacks). */
  drawRoute() {
    const routes = this.form.catalog.routes.filter((r) => r.enabled !== false);
    const current = this.step.with.model;
    const select = SoulDom.el("select", "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100");
    select.appendChild(new Option(routes.length ? "Choose an AI route…" : "No AI routes yet: add one in Soul > AI gateway", ""));
    for (const r of routes) select.appendChild(new Option(`${r.name}  (${String(r.model).split(/[/:]/).pop()})`, r.name)); // its real model
    if (current && !routes.some((r) => r.name === current)) select.appendChild(new Option(`${current} (no such route)`, current));
    select.value = current || "";
    select.addEventListener("change", () => {
      if (select.value) this.step.with.model = select.value;
      else delete this.step.with.model;
    });
    const wrap = SoulDom.el("label", "block text-xs text-slate-400", "AI route (model) *");
    wrap.appendChild(select);
    wrap.appendChild(SoulDom.el("span", "mt-0.5 block text-[11px] text-slate-500", "Which AI answers this step. Routes are set up in Soul > AI gateway."));
    this.el.replaceChildren(SoulWorkflowForm.tip(wrap, "AI route", SoulWorkflowHelp.field(this.step, this.name, this.spec, this.action, false, "")));
  }

  /* Fixed | Ask each run. asked: the name it's asked as, or null. */
  modes(asked) {
    const box = SoulDom.el("div", "flex rounded-md border border-slate-700 p-0.5 text-[11px]");
    for (const [ask, text] of [[false, "Fixed"], [true, "Ask each run"]]) {
      const on = ask === Boolean(asked);
      const tab = SoulDom.el("button", "rounded px-2 py-0.5 " + (on ? "bg-slate-700 text-slate-100" : "text-slate-400 hover:text-slate-200"), text);
      tab.type = "button";
      tab.title = ask ? "Leave it open: whoever starts a run (a trigger, a user, or your test run) fills it in" : "Type the value now: every run uses it";
      tab.addEventListener("click", () => {
        if (on) return;
        if (ask) this.step.with[this.name] = `{{ input.${this.lastAsked || SoulParamField.cleanName(this.name)} }}`;
        else { this.lastAsked = asked; delete this.step.with[this.name]; } // back to Ask: the same name again
        this.draw();
        this.el.dispatchEvent(new Event("change", { bubbles: true })); // the editor's test run values follow
      });
      box.appendChild(tab);
    }
    return box;
  }

  askedField(asked) {
    const row = SoulDom.el("div", "mt-1 flex flex-wrap items-center gap-2 rounded-md border border-brand-500/40 bg-slate-950 px-2.5 py-1.5");
    const name = SoulDom.el("input", "w-36 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-xs text-slate-100");
    name.value = asked;
    name.addEventListener("input", () => {
      const clean = SoulParamField.cleanName(name.value);
      if (clean) this.step.with[this.name] = `{{ input.${clean} }}`;
    });
    row.append(SoulDom.el("span", "text-xs text-slate-300", "Filled in when a run starts, under the name"), name,
      SoulDom.el("span", "text-[11px] text-slate-500", "(use the same name in another field to fill both with one answer)"));
    return row;
  }

  fixedField(value, hint) {
    const shown = value === undefined ? "" : this.asJson ? JSON.stringify(value, null, 2) : String(value);
    const field = SoulDom.input("", { value: shown, placeholder: hint || (this.asJson ? "JSON" : "") });
    if (this.asJson) field.field = SoulParamField.area(field, shown);
    else if (this.spec.long) { // a few sentences, like an AI task: plain text, tall
      field.field = SoulParamField.area(field, shown);
      field.field.classList.remove("font-mono", "min-h-[3.5rem]");
      field.field.style.minHeight = "9rem"; // inline: Tailwind's browser build adds new classes late
    }
    field.field.addEventListener("input", () => this.write(field.field));
    return field.wrap;
  }

  /* A small link by the label: puts a value asked each run inside the text (like a task's sentence). */
  insertLink(input) {
    const link = SoulDom.el("button", "text-[11px] text-brand-500 hover:underline", "+ value asked each run");
    link.type = "button";
    link.title = "In this text: replaces the words you selected, or goes where the cursor is";
    link.addEventListener("mousedown", (event) => event.preventDefault()); // keep the text's selection
    link.addEventListener("click", () => this.insertAsked(input));
    const sync = () => link.classList.toggle("hidden", !SoulParamField.sentence(input.value));
    input.addEventListener("input", sync); // a one-word value: Ask each run does it whole
    sync();
    return link;
  }

  /* Text with words in it (like an AI task), where a value can go inside; a single word or nothing isn't. */
  static sentence(text) {
    return /\S\s+\S/.test(text || "");
  }

  /* Puts {{ input.<name> }} in the text: over the selected words, else at the cursor with spaces around it. */
  insertAsked(input) {
    const known = Object.keys(SoulParamField.asked(this.form.steps));
    const typed = prompt(`Name of the value asked each run${known.length ? ` (already asked: ${known.join(", ")})` : ""}`, known[0] || "topic");
    const clean = SoulParamField.cleanName(typed || "");
    if (!clean) return;
    const token = `{{ input.${clean} }}`;
    const text = input.value;
    const start = input.selectionStart ?? text.length;
    const end = input.selectionEnd ?? start;
    const before = text.slice(0, start);
    const after = text.slice(end);
    if (start === end && (before.trimEnd().endsWith(token) || after.trimStart().startsWith(token))) return; // already there
    const left = before && !/\s$/.test(before) && start === end ? " " : "";
    const right = after && !/^\s/.test(after) && start === end ? " " : "";
    input.value = `${before}${left}${token}${right}${after}`;
    const caret = before.length + left.length + token.length;
    input.setSelectionRange(caret, caret);
    this.write(input);
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  static cleanName(text) {
    return String(text).trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  }

  static area(field, shown) {
    const area = SoulDom.el("textarea", "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 min-h-[3.5rem] resize-y");
    area.value = shown;
    area.placeholder = field.field.placeholder;
    field.field.replaceWith(area);
    return area;
  }

  write(input) {
    const { step, name, spec } = this;
    const text = input.value;
    const where = `${step.id}.${name}`;
    this.form.invalid.delete(where);
    input.classList.remove("border-red-500");
    if (!text.trim()) { delete step.with[name]; return; }
    if (this.asJson) {
      try { step.with[name] = JSON.parse(text); } catch {
        this.form.invalid.add(where);
        input.classList.add("border-red-500");
      }
      return;
    }
    const number = (spec.type === "number" || spec.type === "integer") && /^-?\d+(\.\d+)?$/.test(text.trim());
    const flag = spec.type === "boolean" && ["true", "false"].includes(text.trim());
    step.with[name] = number ? Number(text) : flag ? text.trim() === "true" : text; // templates stay text
  }
}
