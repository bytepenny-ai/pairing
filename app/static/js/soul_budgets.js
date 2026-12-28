/* Soul > AI gateway > 4. Budgets: what each route and each workflow may spend on AI, and what they spent this month
   (Soul's gateway/budgets.py). A route over its budget is skipped for its fallbacks; a workflow over its budget stops
   calling models (the run fails with the reason). 0 or empty = no limit. */

const SOUL_BUDGET_HELP = {
  title: "budgets", tip: "How budgets work", heading: "Budgets", paragraphs: true,
  help: [
    "Route: the most every caller together (apps with gateway keys, and workflows' AI steps) may spend on it in a calendar month (UTC). When it's used up, the route is skipped and its backup routes are tried; with none, calls are refused until the month ends.",
    "Workflow: the most its AI steps (agent.run) may spend in a month, and in one run. A run that reaches its limit stops with the reason in Runs, so a loop gone wrong can't run up a bill.",
    "Costs come from each route's prices (per million tokens, set in the route's JSON). Routes to your own servers cost 0. Empty or 0 means no limit.",
    "Local models only: the workflow's AI steps use only routes marked as running on your own servers (or such a route's fallbacks), so its data never leaves. Mark routes in their form or JSON; Matricxon's routes are marked by themselves.",
  ],
};

class SoulBudgets {
  constructor(box, routes) {
    this.box = box;
    this.routes = routes;
  }

  async render() {
    const budgets = await SoulApi.get("gateway/budgets");
    const head = SoulDom.el("div", "flex items-center gap-1.5");
    head.append(SoulDom.el("p", "text-xs font-medium text-slate-300", "Routes"), SoulConnectorHelp.link(SOUL_BUDGET_HELP));
    const routes = budgets.routes.map((r) => this.row(r.route, r.spent_this_month_usd, [["Monthly $", r.monthly_budget_usd]],
      ([monthly]) => this.saveRoute(r.route, monthly)));
    const workflows = budgets.workflows.map((w) => {
      const local = SoulDom.checkbox("Local models only", w.local_only);
      return this.row(w.workflow, w.spent_this_month_usd, [["Monthly $", w.monthly_usd], ["Per run $", w.per_run_usd]],
        ([monthly, perRun]) => SoulApi.put(`gateway/budgets/workflows/${encodeURIComponent(w.workflow)}`,
          { monthly_usd: monthly, per_run_usd: perRun, local_only: local.field.checked }), local.wrap);
    });
    this.box.replaceChildren(head, ...(routes.length ? routes : [SoulDom.el("p", "text-xs text-slate-500", "No routes yet.")]),
      SoulDom.el("p", "pt-2 text-xs font-medium text-slate-300", "Workflows (their AI steps)"),
      ...(workflows.length ? workflows : [SoulDom.el("p", "text-xs text-slate-500", "No workflows yet.")]));
  }

  /* One line: the name, this month's spending, the limit fields and Save. */
  row(name, spent, fields, save, extra = null) {
    const row = SoulDom.el("div", "flex flex-wrap items-end gap-2 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2");
    const text = SoulDom.el("div", "min-w-0 flex-1");
    text.append(SoulDom.el("p", "truncate text-sm text-slate-200", name),
      SoulDom.el("p", "text-[11px] text-slate-500", `spent this month: $${Number(spent).toFixed(4)}`));
    const inputs = fields.map(([label, value]) => {
      const input = SoulDom.input(label, { type: "number", value: value ? String(value) : "", placeholder: "no limit" });
      input.wrap.classList.add("w-28");
      input.field.min = "0";
      input.field.step = "0.01";
      return input;
    });
    const mark = SoulDom.savedMark();
    const button = SoulDom.button("Save", async () => {
      const values = inputs.map((i) => Number(i.field.value || 0));
      if (values.some((v) => !(v >= 0))) throw new Error("A budget is a positive amount in dollars, or empty for no limit");
      await save(values);
      mark.show("Saved");
    });
    row.append(text, ...inputs.map((i) => i.wrap), ...(extra ? [extra] : []), button, mark);
    return row;
  }

  /* A route's budget is part of the route: it's saved whole, with only the budget changed. */
  async saveRoute(name, monthly) {
    const route = this.routes.find((r) => r.name === name);
    if (!route) throw new Error(`No route named ${name}`);
    const { id, created_at, ...fields } = route; // eslint-disable-line no-unused-vars
    await SoulApi.post("gateway/routes", { ...fields, extra_urls: fields.extra_urls || [], monthly_budget_usd: monthly });
    route.monthly_budget_usd = monthly;
  }
}
