/* Soul > Workflows > Form view: the same definition as the JSON view, as one card per step: its id, the account (or
   a service that needs none), one of that service's actions and the action's fields. Values are written into the
   definition as they're typed; anything the form doesn't show (retry, timeout, extra fields) is kept as it was. */

const SOUL_AGENT_ACTION = {
  key: "agent.run", title: "AI agent: work on a task with tools", connector: "agent", auth: "none",
  params: {
    model: { type: "string", required: true, description: "The AI route that answers (Soul > AI gateway), like claude-fast" },
    task: { type: "string", required: true, long: true, description: "What the agent should do; may use {{ input.x }}" },
    tools: { type: "array", description: 'Actions it may call, like ["zendesk.search"], and approved MCP tools, like "mcp.docs.search"' },
    connections: { type: "object", description: 'The account for each tool\'s service, like {"zendesk": "<connection id>"}' },
    approval: { type: "string", default: "writes", description: "writes: ask a person before changes · none: never ask" },
    max_turns: { type: "integer", default: 8, description: "The most model calls before it stops" },
  },
};

class SoulWorkflowForm {
  static cache = null;

  /* The services, their actions and the company's accounts, loaded once per page. */
  static async catalog() {
    if (SoulWorkflowForm.cache) return SoulWorkflowForm.cache;
    const [connectors, connections, routes] = await Promise.all([SoulApi.get("connectors"), SoulApi.get("connections"),
      SoulApi.get("gateway/routes").catch(() => null)]); // routes: admins only; others type the name
    const groups = connectors.filter((c) => c.actions.length).map((c) => ({
      connector: c.connector, title: c.title, auth: c.auth,
      actions: c.actions.map((a) => ({ ...a, connector: c.connector, auth: c.auth })),
    }));
    groups.push({ connector: "agent", title: "AI agent", auth: "none", actions: [SOUL_AGENT_ACTION] });
    const accounts = {};
    for (const c of connections) (accounts[c.connector] ||= []).push(c);
    SoulWorkflowForm.cache = {
      groups, accounts, byId: new Map(connections.map((c) => [c.id, c])), routes,
      actions: new Map(groups.flatMap((g) => g.actions.map((a) => [a.key, a]))),
    };
    return SoulWorkflowForm.cache;
  }

  /* A small help icon by a field's label; its text opens in the floating help window. */
  static tip(wrap, name, help) {
    const row = SoulDom.el("span", "flex items-center gap-1");
    row.append(wrap.firstChild, SoulConnectorHelp.link({ title: name, heading: name, tip: help[0], help, paragraphs: true, small: true }));
    wrap.prepend(row);
    return wrap;
  }

  constructor(definition, catalog) {
    this.catalog = catalog;
    this.steps = structuredClone(definition.steps || []);
    this.output = definition.output;
    this.invalid = new Set(); // fields whose JSON doesn't parse
    this.el = SoulDom.el("div", "space-y-3");
    const refresh = () => this.summaryEl?.replaceWith(this.summaryEl = SoulParamField.summary(this.steps));
    this.el.addEventListener("change", refresh); // "asked each run" names come and go as fields change
    this.el.addEventListener("input", refresh);
    this.render();
  }

  /* The definition as it is, unfinished steps included: for switching views (Save uses values()). */
  draft() {
    const definition = { steps: this.steps };
    if (this.output !== undefined) definition.output = this.output;
    return structuredClone(definition);
  }

  /* The definition; refuses steps without a service, an action or (when the service needs one) an account. */
  values() {
    if (this.invalid.size) throw new Error(`Fix the JSON in: ${[...this.invalid].join(", ")}`);
    this.steps.forEach((step, i) => {
      if (SoulStepLogic.idProblem(step, this.steps)) throw new Error(`Step ${i + 1}: ${SoulStepLogic.idProblem(step, this.steps)}`);
      const action = this.catalog.actions.get(step.use);
      if (!step.use) throw new Error(`Step ${i + 1}: choose an account or service, then an action`);
      if (action && action.auth !== "none" && !step.connection) throw new Error(`Step ${i + 1}: choose an account`);
    });
    const definition = { steps: this.steps };
    if (this.output !== undefined) definition.output = this.output;
    return structuredClone(definition);
  }

  render() {
    this.invalid.clear();
    const add = SoulDom.button("+ Add a step", () => {
      let n = this.steps.length + 1;
      while (this.steps.some((s) => s.id === `step${n}`)) n += 1;
      this.steps.push({ id: `step${n}`, use: "", with: {} });
      this.render();
    });
    this.graph = new SoulStepGraph(this.steps); // branches and merges (soul_step_graph.js)
    this.summaryEl = SoulParamField.summary(this.steps);
    this.el.replaceChildren(SoulParamField.guide(), ...this.steps.map((step, i) => this.card(step, i)), add, this.summaryEl, this.outputField());
  }

  connectorOf(step) {
    return this.catalog.actions.get(step.use)?.connector ?? (step.use ? step.use.split(".")[0] : "");
  }

  card(step, index) {
    const box = SoulDom.el("div", "rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-3 space-y-2");
    const head = SoulDom.el("div", "flex items-center justify-between gap-2");
    head.appendChild(SoulDom.el("p", "text-xs font-semibold text-slate-200", `Step ${index + 1}`));
    const tools = SoulDom.el("div", "flex gap-1");
    const move = (to) => { [this.steps[index], this.steps[to]] = [this.steps[to], this.steps[index]]; this.render(); };
    if (index > 0) tools.appendChild(this.tiny("↑", "Move up", () => move(index - 1)));
    if (index < this.steps.length - 1) tools.appendChild(this.tiny("↓", "Move down", () => move(index + 1)));
    tools.appendChild(this.tiny("×", "Remove this step", () => {
      if (this.steps.length > 1 && !confirm(`Remove step "${step.id}"?`)) return;
      SoulBranchFields.forget(this.steps, step, this.graph); // steps waiting for it wait for what it waited for
      this.steps.splice(index, 1);
      this.render();
    }));
    head.appendChild(tools);

    const grid = SoulDom.el("div", "grid gap-2 sm:grid-cols-[10rem_1fr]");
    const id = SoulDom.input("Id", { value: step.id || "" });
    const before = step.id;
    id.field.addEventListener("input", () => { step.id = id.field.value.trim(); SoulStepLogic.checkId(id, step, this.steps); });
    id.field.addEventListener("change", () => { // renamed: references to it follow (soul_step_logic.js)
      if (!before || before === step.id || !SoulStepLogic.checkId(id, step, this.steps)) return;
      this.output = SoulStepLogic.rename(this.steps, this.output, before, step.id);
      this.render();
    });
    grid.append(SoulWorkflowForm.tip(id.wrap, "Id", SOUL_FIELD_HELP.id), this.accountPicker(step));
    box.append(head, grid);
    for (const part of [SoulBranchFields.runsAfter(this, step, index), SoulBranchFields.merge(step)]) if (part) box.appendChild(part);
    box.appendChild(this.actionPicker(step));
    const action = this.catalog.actions.get(step.use);
    if (!action) return box;
    const readable = this.graph.ancestors(step.id); // a branch beside it can't be read: it may not be done yet
    const earlier = this.steps.slice(0, index).map((s) => s.id).filter((id) => id && readable.has(id));
    if (earlier.length || step.for_each) {
      box.appendChild(SoulDom.el("p", "text-[11px] text-slate-500", (earlier.length ? `A field can use what an earlier step found: {{ steps.<id>.output… }}, from: ${earlier.join(", ")}.` : "") +
        (step.for_each ? " In the loop, {{ item… }} is the current item." : "")));
    }
    const items = step.for_each ? SoulStepLogic.itemHint(step, this.steps, this.catalog) : "";
    if (items) box.appendChild(SoulDom.el("p", "text-[11px] text-slate-500", items));
    step.with ||= {};
    for (const [name, spec] of Object.entries(action.params)) box.appendChild(this.paramField(step, name, spec, action));
    box.appendChild(SoulStepLogic.fields(step)); // for_each and when (soul_step_logic.js)
    const branches = SoulBranchFields.branches(this, step, this.graph);
    if (branches) box.appendChild(branches);
    const links = SoulDom.el("div", "flex flex-wrap gap-3");
    links.append(SoulBranchFields.addBranch(this, step));
    const drop = SoulBranchFields.removeBranch(this, step, this.graph);
    if (drop) links.appendChild(drop);
    box.appendChild(links);
    const extra = Object.keys(step.with).filter((k) => !(k in action.params));
    if (extra.length) box.appendChild(SoulDom.el("p", "text-[11px] text-slate-500", `Also kept (edit in JSON): ${extra.join(", ")}`));
    return box;
  }

  tiny(label, title, onClick) {
    const node = SoulDom.el("button", "rounded px-1.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200", label);
    node.type = "button";
    node.title = title;
    node.addEventListener("click", onClick);
    return node;
  }

  select(label, help) {
    const wrap = SoulDom.el("label", "block text-xs text-slate-400", label);
    const select = SoulDom.el("select", "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100");
    wrap.appendChild(select);
    SoulWorkflowForm.tip(wrap, label, help);
    return { wrap, select };
  }

  /* An account (its service follows) or a service that needs no account. Services that need one but have none
     yet show disabled, so a step can't be made without its account. */
  accountPicker(step) {
    const { wrap, select } = this.select("Account", SOUL_FIELD_HELP.account);
    select.appendChild(new Option("choose…", ""));
    const free = SoulDom.el("optgroup");
    free.label = "No account needed";
    for (const g of this.catalog.groups.filter((g) => g.auth === "none")) free.appendChild(new Option(g.title, `service:${g.connector}`));
    select.appendChild(free);
    for (const g of this.catalog.groups.filter((g) => g.auth !== "none")) {
      const group = SoulDom.el("optgroup");
      group.label = g.title;
      const accounts = this.catalog.accounts[g.connector] || [];
      for (const a of accounts) group.appendChild(new Option(a.name, `account:${a.id}`));
      if (!accounts.length) {
        const none = new Option("no account yet: connect one in Connectors", "");
        none.disabled = true;
        group.appendChild(none);
      }
      select.appendChild(group);
    }
    const connector = this.connectorOf(step);
    if (step.connection && !this.catalog.byId.has(step.connection)) select.appendChild(new Option(`${step.connection} (not found)`, `account:${step.connection}`));
    const noAccount = this.catalog.groups.some((g) => g.connector === connector && g.auth === "none");
    select.value = step.connection ? `account:${step.connection}` : noAccount ? `service:${connector}` : "";
    select.addEventListener("change", () => {
      const [kind, value] = [select.value.split(":")[0], select.value.slice(select.value.indexOf(":") + 1)];
      const next = kind === "account" ? this.catalog.byId.get(value)?.connector : kind === "service" ? value : "";
      const before = this.connectorOf(step);
      if (kind === "account") step.connection = value; else delete step.connection;
      if (next !== before) { // the old service's fields are parked for a return (soul_step_logic.js)
        SoulStepLogic.switchService(step, before, next, this.catalog.groups.find((g) => g.connector === next)?.actions[0]?.key || "");
      }
      this.render();
    });
    return wrap;
  }

  /* Only the actions of the step's service. */
  actionPicker(step) {
    const { wrap, select } = this.select("Action", SOUL_FIELD_HELP.action);
    const group = this.catalog.groups.find((g) => g.connector === this.connectorOf(step));
    if (!group) {
      select.appendChild(new Option(step.use ? `${step.use} (unknown)` : "choose the account first", step.use || ""));
      select.disabled = !step.use;
      return wrap;
    }
    for (const a of group.actions) select.appendChild(new Option(a.title, a.key));
    if (!this.catalog.actions.has(step.use)) select.appendChild(new Option(`${step.use} (unknown)`, step.use));
    select.value = step.use;
    select.addEventListener("change", () => {
      step.use = select.value;
      SoulStepLogic.switchAction(step, this.catalog.actions.get(select.value)?.params || {}); // keeps values for a return
      this.render();
    });
    return wrap;
  }

  paramField(step, name, spec, action) { // soul_param_field.js: Fixed, or Ask each run
    return new SoulParamField(this, step, name, spec, action).el;
  }

  outputField() {
    const shown = this.output === undefined ? "" : typeof this.output === "string" ? this.output : JSON.stringify(this.output, null, 2);
    const field = SoulDom.input("Output (optional)", { value: shown, placeholder: "Empty: the last step's result" });
    const area = SoulParamField.area(field, shown);
    area.style.minHeight = "8rem"; // inline: Tailwind's browser build adds new classes late
    area.addEventListener("input", () => {
      const text = area.value.trim();
      if (!text) { this.output = undefined; return; }
      try { this.output = JSON.parse(text); } catch { this.output = area.value; } // plain text: one template
    });
    return SoulWorkflowForm.tip(field.wrap, "Output", SOUL_FIELD_HELP.output);
  }
}
