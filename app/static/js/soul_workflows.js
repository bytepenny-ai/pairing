/* Soul > Workflows: the saved workflows (newest version of each), an editor for the definition (a form, or its JSON), and a way to
   start a run with some input. Saving makes a new version; runs already going keep the version they started with. */

const SOUL_WORKFLOW_EXAMPLE = {
  steps: [
    { id: "fetch", use: "http.request", with: { url: "https://api.github.com/repos/{{ input.repo }}" } },
  ],
  output: { stars: "{{ steps.fetch.output.body.stargazers_count }}" },
};

class SoulWorkflows {
  constructor(page) {
    this.page = page;
    this.listEl = document.getElementById("soul-workflow-list");
    this.editorEl = document.getElementById("soul-workflow-editor");
  }

  async load() {
    SoulWorkflowForm.cache = null; // new accounts or connectors show in the form
    const admin = document.getElementById("soul-root").dataset.admin === "yes"; // only admins publish
    const [workflows, published, groups] = await Promise.all([SoulApi.get("workflows"),
      admin ? SoulApi.get("published") : [], admin ? api("/api/groups").catch(() => []) : []]);
    this.canPublish = admin;
    this.groupNames = Object.fromEntries(groups.map((g) => [g.id, g.name]));
    this.savedNames = new Set(workflows.map((w) => w.workflow_name));
    this.published = Object.fromEntries(published.map((p) => [p.workflow_name, p]));
    this.definitions = Object.fromEntries(workflows.map((w) => [w.workflow_name, w.definition])); // for Publish's inputs
    // the page opens on the list; the editor opens from Edit or New workflow
    const add = SoulDom.el("div");
    add.appendChild(SoulDom.button("+ New workflow", () => this.edit("", SOUL_WORKFLOW_EXAMPLE), "primary"));
    const grid = SoulDom.el("div", SoulWorkflowListBar.gridClass(SoulWorkflowListBar.columns()));
    const cards = workflows.map((w) => [w, this.row(w)]);
    const search = SoulDom.input("", { placeholder: "Find a workflow…", value: this.filter || "" });
    search.wrap.classList.add("min-w-0", "flex-1");
    const count = SoulDom.el("p", "text-[11px] text-slate-500");
    const show = () => { // by its name, or what its steps do (their ids and actions)
      this.filter = search.field.value;
      const words = this.filter.trim().toLowerCase();
      const shown = cards.filter(([w]) => !words || `${w.workflow_name} ${(w.definition.steps || []).map((st) => `${st.id} ${st.use}`).join(" ")}`
        .toLowerCase().includes(words));
      grid.replaceChildren(...(shown.length ? shown.map(([, card]) => card)
        : [SoulDom.el("p", "text-xs text-slate-500", workflows.length ? "No workflow matches." : "No workflows yet: make one with New workflow.")]));
      count.textContent = words ? `${shown.length} of ${workflows.length} workflows` : "";
    };
    search.field.addEventListener("input", show);
    show();
    const bar = SoulDom.el("div", "flex flex-wrap items-end gap-2");
    bar.append(search.wrap, SoulWorkflowListBar.columnSwitch(grid));
    this.listEl.replaceChildren(bar, count, grid, add);
    if (!this.editorEl.childElementCount) this.close();
  }

  /* Who gets this workflow in their Automations page: set with its Publish button. */
  audience(published) {
    if (!published) return SoulDom.el("p", "text-[11px] text-slate-500", "Not published: users don't see it (press Publish)");
    const names = (published.groups || []).map((id) => this.groupNames[id] || "a removed group");
    const who = names.length ? names.join(", ") : "everyone";
    const how = { once_per_user: " · once per user", once_for_group: " · once for the group", results_only: " · results only" }[published.run_mode]
      || (published.limit_runs ? ` · up to ${published.limit_runs} per user per ${published.limit_per}` : "");
    const line = SoulDom.el("p", "truncate text-[11px] text-emerald-400", `Published to: ${who}${how}${published.as_tool ? " · also in chats" : ""}`);
    line.title = line.textContent; // the whole line when it's cut short
    return line;
  }

  /* The editor's "Who gets it" box: who sees this workflow in Automations, and the way to change it. */
  whoGetsIt(name) {
    const box = SoulDom.el("div", "flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-700 px-3 py-2");
    const saved = name && this.savedNames?.has(name);
    const text = !this.canPublish ? SoulDom.el("p", "text-[11px] text-slate-500", "Users get it once an admin publishes it.")
      : saved ? this.audience(this.published[name])
        : SoulDom.el("p", "text-[11px] text-slate-500", "Who gets it: save the workflow first, then choose who sees it.");
    box.appendChild(text);
    if (this.canPublish && saved) {
      const label = this.published[name] ? "Change who gets it" : "Publish: choose who gets it";
      box.appendChild(SoulDom.button(label, () => SoulPublishForm.open(this, name, this.published[name])));
    }
    return box;
  }

  /* Values still holding a placeholder like <owner> (the helper writes those when it can't know them), as
     "<owner> in issues › repo". An AI step's model "<route>" too; HTML tags in a text aren't placeholders. */
  static placeholders(definition) {
    const html = new Set("a b i u p s br hr em strong small div span ul ol li h1 h2 h3 h4 h5 h6 code pre img table tr td th blockquote sub sup mark".split(" "));
    const found = [];
    for (const step of definition?.steps || []) {
      for (const [field, value] of Object.entries(step.with || {})) {
        for (const [, name] of JSON.stringify(value).matchAll(/<([a-z][a-z0-9 _-]{1,40})>/gi)) {
          if (!html.has(name.toLowerCase())) found.push(`<${name}> in ${step.id} › ${field}`);
        }
      }
    }
    return found;
  }

  close() {
    SoulSidePanel.close(); // a step open from the Steps map
    this.editorEl.replaceChildren();
    this.editorEl.classList.add("hidden");
  }

  row(workflow) {
    // narrow cards (2 per row): the buttons move under the text instead of squeezing it into a column of words
    const row = SoulDom.el("div", "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border border-slate-800 bg-slate-900 px-4 py-2.5");
    const text = SoulDom.el("div", "min-w-0 flex-1");
    text.style.minWidth = "15rem"; // inline: Tailwind's browser build adds new classes late
    text.append(
      SoulDom.el("p", "text-sm text-slate-200 truncate", workflow.workflow_name),
      SoulDom.el("p", "text-[11px] text-slate-500",
        `version ${workflow.version} · ${workflow.definition.steps.length} steps · ${SoulDom.time(workflow.created_at)}`),
    );
    if (this.canPublish) text.appendChild(this.audience(this.published[workflow.workflow_name]));
    const buttons = SoulDom.el("div", "flex shrink-0 gap-2");
    const published = this.published[workflow.workflow_name];
    if (this.canPublish) {
      buttons.appendChild(SoulDom.button(published ? "Published ✓" : "Publish", () => SoulPublishForm.open(this, workflow.workflow_name, published)));
    }
    buttons.appendChild(SoulDom.button("Edit", () => this.edit(workflow.workflow_name, workflow.definition)));
    buttons.appendChild(SoulDom.button("Delete", async () => {
      const name = workflow.workflow_name;
      if (!confirm(`Delete the workflow "${name}"? Its triggers go too, and users lose it from Automations and chats. Past runs stay in Runs.`)) return;
      await SoulApi.del(`workflows/${encodeURIComponent(name)}`);
      this.close();
      await this.load();
    }, "danger"));
    row.append(text, buttons);
    return row;
  }

  edit(name, definition) {
    this.definition = definition;
    const nameInput = SoulDom.input("Name", { value: name, placeholder: "like ticket-to-slack" });
    const holder = SoulDom.el("div");
    const testRun = new SoulTestRun(this, name, definition); // the values asked each run, for Save and run
    const mark = SoulDom.savedMark();
    let users = null; // the "Who gets it" box, made below
    const save = async () => {
      const left = SoulWorkflows.placeholders(this.current());
      if (left.length && !confirm(`Still to fill in: ${left.join("; ")}.\nRuns fail until it's replaced with the real value. Save anyway?`)) return;
      const saved = await SoulApi.post("workflows", { name: nameInput.field.value.trim(), definition: this.current() });
      SoulDom.error("");
      await this.load();
      mark.show(`Saved: version ${saved.version}`);
      const fresh = this.whoGetsIt(saved.workflow_name); // now saved: it can be published
      users.replaceWith(fresh);
      users = fresh;
      return saved;
    };
    const run = async () => {
      const given = testRun.values(nameInput.field.value.trim()); // refuses empty ones: the run could only fail
      await save();
      const started = await SoulApi.post("runs", { workflow: nameInput.field.value.trim(), input: given });
      this.page.show("runs", started.id);
    };
    const row = SoulDom.el("div", "flex flex-wrap gap-2");
    row.append(SoulDom.button("Save", save, "primary"), SoulDom.button("Save and run", run),
      SoulDom.button("Close", () => this.close()), mark);
    const head = SoulDom.el("div", "flex items-center justify-between gap-3");
    const title = SoulDom.el("div", "flex items-center gap-1.5");
    title.append(SoulDom.el("h3", "text-sm font-semibold text-slate-200", name ? `Edit ${name}` : "New workflow"), SoulConnectorHelp.link(SOUL_WORKFLOW_HELP));
    this.tabs = SoulDom.el("div", "flex rounded-md border border-slate-700 p-0.5 text-xs");
    head.append(title, this.tabs);
    SoulWorkflowForm.tip(nameInput.wrap, "Name", SOUL_FIELD_HELP.name);
    holder.addEventListener("change", () => testRun.refresh(nameInput.field.value.trim())); // asked values come and go
    users = this.whoGetsIt(name);
    this.editorEl.replaceChildren(head, users, nameInput.wrap, holder, testRun.box, row);
    this.editorEl.classList.remove("hidden");
    this.editorEl.scrollIntoView({ behavior: "smooth", block: "start" });
    this.holder = holder;
    this.name = name;
    this.show("map").catch((error) => SoulDom.error(error.message)); // every workflow opens on its Steps map
  }

  /* The definition as it is now, from whichever view is open. */
  current() {
    if (this.form) return this.form.values();
    try { return JSON.parse(this.json.value); } catch (error) { throw new Error(`The definition isn't valid JSON: ${error.message}`); }
  }

  /* Steps map, Form or JSON: all edit the same definition, so switching keeps what was typed. */
  async show(mode) {
    if (this.holder.childElementCount) { // unfinished steps go along as they are; broken JSON stays put
      this.definition = this.form ? this.form.draft() : this.current();
    }
    SoulWorkflows.mode(this.name, mode);
    SoulSidePanel.close(); // a step open from the map
    this.form = null;
    this.json = null;
    if (mode === "form" || mode === "map") {
      this.form = new SoulWorkflowForm(this.definition, await SoulWorkflowForm.catalog());
      this.holder.replaceChildren(mode === "map" ? new SoulStepMap(this.form).el : this.form.el); // soul_step_map.js
    } else {
      this.json = SoulDom.input("Definition (JSON)", { type: "textarea", value: JSON.stringify(this.definition, null, 2) });
      this.holder.replaceChildren(this.json.wrap);
      this.json = this.json.field;
    }
    this.tabs.replaceChildren(...[["map", "Steps map"], ["form", "Form"], ["json", "JSON"]].map(([key, label]) => {
      const tab = SoulDom.el("button", "rounded px-2.5 py-1 " +
        (key === mode ? "bg-slate-700 text-slate-100" : "text-slate-400 hover:text-slate-200"), label);
      tab.type = "button";
      tab.addEventListener("click", () => key !== mode && this.show(key).catch((error) => SoulDom.error(error.message)));
      return tab;
    }));
  }

  /* The view last used for this workflow, remembered in this browser; at first the Steps map for a workflow with
     branches, else the view last used for any workflow. */
  static mode(name, set, branched = false) {
    const views = ["map", "form", "json"];
    try {
      if (set) {
        localStorage.setItem("soul-workflow-view", set);
        if (name) localStorage.setItem(`soul-workflow-view:${name}`, set);
        return set;
      }
      const own = name && localStorage.getItem(`soul-workflow-view:${name}`);
      if (views.includes(own)) return own;
      if (branched) return "map";
      const last = localStorage.getItem("soul-workflow-view");
      return views.includes(last) && last !== "map" ? last : "form";
    } catch { return set || (branched ? "map" : "form"); }
  }
}
