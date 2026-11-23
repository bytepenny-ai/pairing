/* Soul > Triggers > Form view of a trigger's settings (the same object as the JSON view). Schedules get a cron
   with ready-made choices, polls the workflow form's account → action → fields pickers (SoulPollStep). Help texts:
   the ? icons. */

const SOUL_TRIGGER_HELP = {
  title: "triggers", tip: "How triggers work", heading: "How a trigger works",
  help: [
    "A trigger starts a workflow by itself, without a person pressing Run. Each trigger starts one workflow.",
    "Schedule: at set times, like every weekday at 08:00, in your time zone.",
    "Webhook: when another service sends Soul a message. Soul shows the address once, after it's made: paste it in the other service. What it sends becomes the run's input.body.",
    "Poll: every few minutes Soul runs one action (like finding new Zendesk tickets) and starts a run for each item it hasn't seen before. The item becomes the run's input.item.",
    "Input (all kinds): fixed values the run starts with, read in the workflow as {{ input.<name> }}.",
    "Form and JSON edit the same settings: switch any time. Pause stops a trigger without deleting it; its runs show in Runs.",
  ],
};

const SOUL_TRIGGER_FIELDS = {
  cron: ["When to run, as a cron line: minute hour day-of-month month day-of-week.", "Like 0 8 * * 1-5: 08:00 on Monday to Friday. Pick a common one from the list, or write your own."],
  timezone: ["The time zone the schedule's times are in. Default UTC (GMT+0); for local time use a name like Europe/London."],
  input: ["Fixed values every run starts with, as JSON, like {\"team\": \"support\"}.", "The workflow reads them as {{ input.team }}."],
  every_minutes: ["How often to check, in minutes (1 to 1440)."],
  items_path: ["Where the list of items is in the action's result, like results or value. Empty: the result itself is the list."],
  id_field: ["The field that tells items apart, usually id. An item whose id was seen before doesn't start a run again."],
  fire_on_first: ["Off: the first check only remembers what already exists, so only newer items start runs. On: every item found on the first check starts a run too."],
};

const SOUL_CRON_CHOICES = [
  ["0 8 * * 1-5", "Weekdays at 08:00"], ["0 8 * * *", "Every day at 08:00"], ["0 9 * * 1", "Mondays at 09:00"],
  ["0 8 1 * *", "The 1st of each month at 08:00"], ["0 * * * *", "Every hour"], ["*/15 * * * *", "Every 15 minutes"],
];

class SoulTriggerForm {
  /* inputs: {names, labels} of the workflow's inputs: plain fields for them; none: the JSON field. */
  constructor(kind, config, catalog, inputs = null) {
    this.kind = kind;
    this.config = structuredClone(config || {});
    this.invalid = new Set();
    this.el = SoulDom.el("div", "space-y-3");
    if (kind === "schedule") this.schedule();
    if (kind === "poll") this.poll(catalog);
    if (inputs?.names.length) {
      this.inputs = new SoulInputValues(inputs.names, this.config.input, inputs.labels, inputs.places);
      const wrap = SoulDom.el("div", "space-y-2 rounded-md border border-slate-700 px-3 py-2");
      wrap.append(SoulDom.el("p", "text-xs font-medium text-slate-200", "Values for the workflow"), this.inputs.box);
      this.el.appendChild(wrap);
    } else {
      this.el.appendChild(this.json("input", "Input (optional)"));
    }
  }

  values() {
    if (this.invalid.size) throw new Error(`Fix the JSON in: ${[...this.invalid].join(", ")}`);
    if (this.kind === "schedule" && !String(this.config.cron || "").trim()) {
      throw new Error("Fill in when to run (cron), like 0 8 * * 1-5 for weekdays at 08:00, or pick one from Common choices.");
    }
    if (this.kind === "poll" && !(Number(this.config.every_minutes) >= 1)) {
      throw new Error("Fill in how often to check, in minutes (1 or more).");
    }
    const config = structuredClone(this.config);
    if (this.inputs) config.input = this.inputs.values();
    if (this.step) Object.assign(config, this.step.values());
    return config;
  }

  schedule() {
    const cron = this.text("cron", "When (cron)", "0 8 * * 1-5");
    const presets = SoulDom.el("select", "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300");
    presets.appendChild(new Option("Common choices…", ""));
    for (const [value, label] of SOUL_CRON_CHOICES) presets.appendChild(new Option(`${label} (${value})`, value));
    presets.addEventListener("change", () => {
      if (!presets.value) return;
      cron.field.value = presets.value;
      this.config.cron = presets.value;
    });
    cron.wrap.appendChild(presets);
    this.config.timezone ||= "UTC";
    this.el.append(cron.wrap, this.text("timezone", "Time zone", "UTC").wrap);
  }

  poll(catalog) {
    this.step = new SoulPollStep(this.config, catalog);
    for (const key of ["use", "connection", "with"]) delete this.config[key]; // kept by the step
    const fire = SoulWorkflowForm.tip(SoulDom.el("div", "block text-xs text-slate-400", "First check"), "First check",
      SOUL_TRIGGER_FIELDS.fire_on_first);
    const line = SoulDom.el("label", "mt-1 flex items-center gap-2 text-xs text-slate-300");
    const box = SoulDom.el("input");
    box.type = "checkbox";
    box.checked = Boolean(this.config.fire_on_first);
    box.addEventListener("change", () => { this.config.fire_on_first = box.checked; });
    line.append(box, "Also start runs for what exists at the first check");
    fire.appendChild(line);
    this.el.append(this.text("every_minutes", "Check every (minutes)", "5", true).wrap, this.step.el,
      this.text("items_path", "Items are at (optional)", "results").wrap, this.text("id_field", "Item id field", "id").wrap, fire);
  }

  text(name, label, placeholder, number = false) {
    const value = this.config[name];
    const input = SoulDom.input(label, { type: number ? "number" : "text", value: value === undefined ? "" : String(value), placeholder });
    input.field.addEventListener("input", () => {
      const text = input.field.value.trim();
      if (!text) delete this.config[name];
      else this.config[name] = number ? Number(text) : text;
    });
    SoulWorkflowForm.tip(input.wrap, label, SOUL_TRIGGER_FIELDS[name]);
    return input;
  }

  json(name, label) {
    const value = this.config[name];
    const input = SoulDom.input(label, { value: "" });
    const area = SoulDom.el("textarea", "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 min-h-[4rem] resize-y");
    area.value = value && Object.keys(value).length ? JSON.stringify(value, null, 2) : "";
    area.placeholder = '{"team": "support"}';
    input.field.replaceWith(area);
    area.addEventListener("input", () => {
      this.invalid.delete(name);
      area.classList.remove("border-red-500");
      if (!area.value.trim()) { this.config[name] = {}; return; }
      try { this.config[name] = JSON.parse(area.value); } catch {
        this.invalid.add(name);
        area.classList.add("border-red-500");
      }
    });
    return SoulWorkflowForm.tip(input.wrap, label, SOUL_TRIGGER_FIELDS[name]);
  }
}

/* A poll's action: the workflow form's account → action → fields, for one step without an id. */
class SoulPollStep extends SoulWorkflowForm {
  static fixedOnly = true; // its fields are fixed values (soul_param_field.js)

  constructor(config, catalog) {
    super({ steps: [{ id: "poll", use: config.use || "", connection: config.connection, with: config.with || {} }] }, catalog);
  }

  render() {
    this.invalid.clear();
    const step = this.steps[0];
    if (!step.connection) delete step.connection;
    const box = SoulDom.el("div", "rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-3 space-y-2");
    box.append(SoulDom.el("p", "text-xs font-semibold text-slate-200", "What to check"), this.accountPicker(step), this.actionPicker(step));
    const action = this.catalog.actions.get(step.use);
    if (action) for (const [name, spec] of Object.entries(action.params)) box.appendChild(this.paramField(step, name, spec, action));
    this.el.replaceChildren(box);
  }

  values() {
    if (!this.steps[0].use) throw new Error("Choose what the poll checks: an account, then an action");
    const step = super.values().steps[0];
    const picked = { use: step.use, with: step.with || {} };
    if (step.connection) picked.connection = step.connection;
    return picked;
  }
}
