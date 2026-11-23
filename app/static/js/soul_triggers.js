/* Soul > Triggers: schedules, webhooks and polls that start workflows. Adding or editing one opens in the side panel
   (the "Add a trigger" button is above the list). Users' own schedules (Automations > Schedules) are listed too, with
   whose they are, and a filter picks the admins' or one user's. A webhook's address (with its secret token) is shown once, right
   after it's made: Soul keeps only a hash of the token. */

const SOUL_TRIGGER_EXAMPLES = {
  schedule: { cron: "0 8 * * 1-5", timezone: "UTC", input: {} },
  webhook: { input: {} },
  poll: { every_minutes: 5, use: "zendesk.search", with: { query: "status:new" }, items_path: "", id_field: "id" },
};

class SoulTriggers {
  constructor() {
    this.listEl = document.getElementById("soul-trigger-list");
    this.formEl = document.getElementById("soul-trigger-form");
    this.bar = new SoulTriggerListBar(() => this.showList()); // search, filters, sort, pages (soul_trigger_list_bar.js)
  }

  async load() {
    SoulWorkflowForm.cache = null; // new accounts show in the poll form
    const [triggers, workflows, users, groups, published] = await Promise.all([SoulApi.get("triggers"), SoulApi.get("workflows"),
      api("/api/settings/users").catch(() => []), api("/api/groups").catch(() => []), SoulApi.get("published").catch(() => [])]);
    this.definitions = Object.fromEntries(workflows.map((w) => [w.workflow_name, w.definition])); // its {{ input.x }} names
    this.published = Object.fromEntries(published.map((p) => [p.workflow_name, p])); // their defaults
    this.triggers = triggers;
    this.groups = groups;
    this.groupNames = Object.fromEntries(groups.map((g) => [g.id, g.name]));
    this.names = Object.fromEntries(users.map((u) => [u.id, u.username]));
    this.workflowNames = workflows.map((w) => w.workflow_name);
    const head = SoulDom.el("div", "flex flex-wrap items-center gap-2");
    head.appendChild(this.workflowNames.length
      ? SoulDom.button("Add a trigger", () => this.renderForm(this.workflowNames), "primary")
      : SoulDom.el("p", "text-xs text-slate-500", "Save a workflow first (Workflows): a trigger starts one."));
    const bar = this.bar.element(this.ownerFilter()); // whose triggers, beside the other filters
    bar.classList.add("mt-4"); // room under "Add a trigger"
    this.formEl.replaceChildren(head, bar);
    this.showList();
  }

  /* Everyone's, the admins' (made in Soul by admins and builders), or one user's own schedules. */
  ownerFilter() {
    const owners = [...new Set(this.triggers.map((t) => t.owner_id).filter(Boolean))];
    const filter = SoulDom.el("select", "rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100");
    filter.append(new Option("Every trigger", ""), new Option("The admins'", "admins"),
      ...owners.map((id) => new Option(`${this.ownerName(id)}'s schedules`, id)));
    filter.value = owners.includes(this.owner) || this.owner === "admins" ? this.owner : "";
    filter.addEventListener("change", () => { this.owner = filter.value; this.bar.page = 0; this.showList(); });
    return filter;
  }

  ownerName(id) {
    return this.names?.[id] || "A user";
  }

  showList() { // not show(): that one switches the form between Form and JSON
    const owned = this.triggers.filter((t) => !this.owner || (this.owner === "admins" ? !t.owner_id : t.owner_id === this.owner));
    const result = this.bar.apply(owned, (id) => this.ownerName(id));
    const rows = result.shown.map((t) => this.row(t));
    this.listEl.replaceChildren(this.bar.pager(result, this.triggers.length), ...(rows.length ? rows :
      [SoulDom.el("p", "text-xs text-slate-500", this.triggers.length ? "No triggers match." : "No triggers yet.")]),
    ...(result.pages > 1 ? [this.bar.pager(result, this.triggers.length)] : []));
  }

  row(trigger) {
    const row = SoulDom.el("div", "flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900 px-4 py-2.5");
    const text = SoulDom.el("div", "min-w-0");
    const what = { schedule: trigger.config.cron, poll: `every ${trigger.config.every_minutes} min: ${trigger.config.use}`, webhook: "incoming webhook" };
    text.append(
      SoulDom.el("p", "text-sm text-slate-200 truncate", `${trigger.kind} → ${trigger.workflow_name}${trigger.owner_id ? ` · ${this.ownerName(trigger.owner_id)}'s schedule` : ""}`),
      SoulDom.el("p", "text-[11px] text-slate-500 truncate",
        `${what[trigger.kind] || ""}${trigger.next_run_at ? " · next " + SoulDom.time(trigger.next_run_at) : ""}${trigger.enabled ? "" : " · paused"}`),
      ...(trigger.groups?.length ? [SoulDom.el("p", "text-[11px] text-emerald-400 truncate", `Runs seen by: ${SoulGroupPicker.words(trigger.groups, this.groupNames)}`)] : []),
    );
    if (trigger.last_error) text.appendChild(SoulDom.el("p", "text-[11px] text-red-400 truncate", trigger.last_error));
    const buttons = SoulDom.el("div", "flex shrink-0 gap-2");
    buttons.append(
      SoulDom.button(trigger.enabled ? "Pause" : "Resume", async () => {
        await SoulApi.post(`triggers/${trigger.id}/${trigger.enabled ? "disable" : "enable"}`);
        await this.load();
      }),
      SoulDom.button("Edit", () => this.renderForm(this.workflowNames, trigger)),
      SoulDom.button("Delete", async () => {
        if (!confirm("Delete this trigger?")) return;
        await SoulApi.del(`triggers/${trigger.id}`);
        await this.load();
      }, "danger"),
    );
    row.append(text, buttons);
    return row;
  }

  /* A new trigger, or (trigger given) an existing one to change: its workflow and settings. Its kind stays; a
     webhook keeps its address. */
  renderForm(workflowNames, trigger = null, preset = null) { // preset: the helper's {workflow, kind, config}
    if (!workflowNames.length) {
      SoulDom.error("Save a workflow first (Workflows): a trigger starts one.");
      return;
    }
    const select = (label, options) => {
      const wrap = SoulDom.el("label", "block text-xs text-slate-400", label);
      const field = SoulDom.el("select", "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100");
      for (const option of options) field.appendChild(new Option(option, option));
      const from = trigger ? { workflow: trigger.workflow_name, kind: trigger.kind } : preset;
      if (from) field.value = label === "Workflow" ? from.workflow : from.kind;
      wrap.appendChild(field);
      return { wrap, field };
    };
    const workflow = select("Workflow", workflowNames);
    const kind = select("Kind", Object.keys(SOUL_TRIGGER_EXAMPLES));
    SoulWorkflowForm.tip(workflow.wrap, "Workflow", ["The workflow this trigger starts. Each run uses the workflow's newest version."]);
    SoulWorkflowForm.tip(kind.wrap, "Kind", ["schedule: at set times · webhook: when another service sends Soul a message · poll: checks a service every few minutes for new items.",
      "A trigger's kind can't change after it's made: delete it and add a new one."]);
    this.holder = SoulDom.el("div");
    this.tabs = SoulDom.el("div", "flex rounded-md border border-slate-700 p-0.5 text-xs");
    this.kind = trigger ? trigger.kind : kind.field.value;
    this.config = trigger ? trigger.config : preset?.config || SOUL_TRIGGER_EXAMPLES[this.kind];
    this.workflowField = workflow.field;
    const hint = SoulDom.el("p", "mt-1 text-[11px] text-slate-500");
    workflow.wrap.appendChild(hint);
    const showHint = () => {
      const names = this.reads(workflow.field.value);
      hint.textContent = names.length
        ? `This workflow asks each run: ${names.join(", ")}. Fill ${names.length === 1 ? "it" : "them"} in below (each says where it goes).`
        : "This workflow reads no inputs.";
    };
    showHint();
    if (!trigger && !preset) this.config = this.withInputs(this.config, workflow.field.value);
    const redraw = () => {
      this.holder.replaceChildren(); // the form is made again from this.config
      this.show(SoulTriggers.mode()).catch((error) => SoulDom.error(error.message));
    };
    workflow.field.addEventListener("change", () => {
      showHint();
      if (trigger) return; // an existing trigger keeps what it has
      try { this.config = this.withInputs(this.current(), workflow.field.value, false); } catch { return; } // broken JSON: leave it
      redraw();
    });
    kind.field.addEventListener("change", () => {
      this.kind = kind.field.value;
      this.config = this.withInputs(SOUL_TRIGGER_EXAMPLES[this.kind], workflow.field.value); // a new kind starts from its example
      redraw();
    });
    if (trigger) kind.field.disabled = true;
    const parse = () => this.current();
    const audience = SoulGroupPicker.build(this.groups || [], trigger?.groups);
    const buttons = SoulDom.el("div", "flex flex-wrap gap-2 pt-1");
    if (trigger) {
      buttons.append(SoulDom.button("Save changes", async (node) => {
        await SoulApi.put(`triggers/${trigger.id}`, { workflow: workflow.field.value, config: parse(), groups: audience.values() });
        await SoulDom.done(node, "Trigger saved.");
        SoulSidePanel.close();
        await this.load();
      }, "primary"));
    } else {
      buttons.appendChild(SoulDom.button("Create trigger", async (node) => {
        const created = await SoulApi.post("triggers", { workflow: workflow.field.value, kind: kind.field.value, config: parse(), groups: audience.values() });
        await this.load();
        if (created.webhook_path) return this.showWebhook(created); // shown once: the panel stays open for it
        await SoulDom.done(node, "Trigger created.");
        SoulSidePanel.close();
      }, "primary"));
    }
    buttons.appendChild(SoulDom.button("Cancel", () => SoulSidePanel.close()));
    const title = trigger ? `Edit the ${trigger.kind} trigger` : "Add a trigger";
    const note = trigger?.kind === "webhook" ? [SoulDom.el("p", "text-[11px] text-slate-500", "Its address stays the same.")] : [];
    const head = SoulDom.el("div", "flex items-center justify-between gap-3");
    const heading = SoulDom.el("div", "flex items-center gap-1.5");
    heading.append(SoulDom.el("span", "text-[11px] text-slate-500", "How triggers work"), SoulConnectorHelp.link(SOUL_TRIGGER_HELP));
    head.append(heading, this.tabs);
    const settings = SoulDom.el("p", "text-xs font-medium text-slate-300", "Settings");
    this.body = SoulDom.el("div", "space-y-3");
    this.body.append(head, ...note, workflow.wrap, kind.wrap, settings, this.holder, ...(trigger?.owner_id ? [] : [audience.box]), buttons);
    SoulSidePanel.open("36rem", title, [this.body], "text-slate-100");
    this.show(SoulTriggers.mode()).catch((error) => SoulDom.error(error.message));
  }

  /* What the form asks for: the names, and their labels from Publish ("Topic (a dev.to tag)…"). */
  inputsOf(name) {
    const published = this.published?.[name]?.inputs || {};
    const labels = Object.fromEntries(Object.entries(published).map(([n, spec]) => [n, spec.description]).filter(([, d]) => d));
    return name ? { names: this.reads(name), labels, places: SoulParamField.places(this.definitions?.[name]) } : null;
  }

  /* The {{ input.<name> }} names a workflow reads (a schedule adds scheduled_at itself). */
  reads(name) {
    return SoulPublishForm.readNames(this.definitions?.[name]).filter((n) => n !== "scheduled_at");
  }

  /* config with an Input holding each name the workflow reads: what's typed, else the published default, else "". */
  withInputs(config, name, keepOthers = true) { // keepOthers false: another workflow, so only its own names
    const defaults = this.published?.[name]?.inputs || {};
    const typed = config?.input || {};
    const input = Object.fromEntries(this.reads(name).map((n) => [n, typed[n] ?? defaults[n]?.default ?? ""]));
    return { ...structuredClone(config || {}), input: keepOthers ? { ...typed, ...input } : input };
  }

  /* The settings as they are now, from whichever view is open. */
  current() {
    if (this.form) return this.form.values();
    try { return JSON.parse(this.json.value); } catch (error) { throw new Error(`The settings aren't valid JSON: ${error.message}`); }
  }

  /* Form or JSON: both edit the same settings, so switching keeps what was typed. */
  async show(mode) {
    if (this.holder.childElementCount) this.config = this.current(); // throws while the JSON is broken: stay
    SoulTriggers.mode(mode);
    this.form = null;
    this.json = null;
    if (mode === "form") {
      const catalog = this.kind === "poll" ? await SoulWorkflowForm.catalog() : null;
      this.form = new SoulTriggerForm(this.kind, this.config, catalog, this.inputsOf(this.workflowField?.value));
      this.holder.replaceChildren(this.form.el);
    } else {
      const input = SoulDom.input("Settings (JSON)", { type: "textarea", value: JSON.stringify(this.config, null, 2) });
      input.field.classList.replace("min-h-[14rem]", "min-h-[8rem]");
      this.holder.replaceChildren(input.wrap);
      this.json = input.field;
    }
    this.tabs.replaceChildren(...[["form", "Form"], ["json", "JSON"]].map(([key, label]) => {
      const tab = SoulDom.el("button", "rounded px-2.5 py-1 " +
        (key === mode ? "bg-slate-700 text-slate-100" : "text-slate-400 hover:text-slate-200"), label);
      tab.type = "button";
      tab.addEventListener("click", () => key !== mode && this.show(key).catch((error) => SoulDom.error(error.message)));
      return tab;
    }));
  }

  /* The last view used, remembered in this browser. */
  static mode(set) {
    try {
      if (set) localStorage.setItem("soul-trigger-view", set);
      return localStorage.getItem("soul-trigger-view") === "json" ? "json" : "form";
    } catch { return set || "form"; }
  }

  async showWebhook(created) {
    const link = await api("/api/soul/link");
    const box = SoulDom.el("div", "space-y-2 rounded-md border border-warning-500/50 px-3 py-3");
    box.append(
      SoulDom.el("p", "text-xs text-slate-300", "The webhook's address. Copy it now: it isn't shown again."),
      SoulDom.el("p", "font-mono text-xs text-slate-100 break-all select-all", `${link.url}${created.webhook_path}`),
      SoulDom.el("p", "text-[11px] text-slate-500", "Outside services must reach Soul's address. The posted JSON becomes the run's input.body."),
    );
    const address = `${link.url}${created.webhook_path}`;
    const copy = SoulDom.button("Copy", async () => { await SoulClipboard.copy(address); copy.textContent = "Copied"; });
    this.body.replaceChildren(box, SoulDom.el("div", "flex gap-2"));
    this.body.lastChild.append(copy, SoulDom.button("Done", () => SoulSidePanel.close(), "primary"));
  }
}
