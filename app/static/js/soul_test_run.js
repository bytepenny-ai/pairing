/* Soul > Workflows > editor: "Test run values", what Save and run starts the run with. One plain field per value
   the steps ask each run ({{ input.<name> }}), starting from the published default; it follows the steps as they
   change. Real runs get these values from their trigger, or from the user who starts them. */

class SoulTestRun {
  constructor(workflows, name, definition) {
    this.workflows = workflows;
    this.typed = {};
    this.box = SoulDom.el("div", "space-y-2 rounded-md border border-slate-700 px-3 py-2");
    this.refresh(name, definition);
  }

  names(definition) {
    return SoulPublishForm.readNames(definition).filter((n) => n !== "scheduled_at");
  }

  /* Draws the fields again for the steps as they are now, keeping what was typed. */
  refresh(name, definition = null) {
    let current = definition;
    if (!current) { try { current = this.workflows.current(); } catch { return; } } // broken JSON: keep the fields
    if (this.fields) this.typed = { ...this.typed, ...this.fields.values() };
    const defaults = this.workflows.published?.[name]?.inputs || {};
    const names = this.names(current);
    const given = Object.fromEntries(names.map((n) => [n, this.typed[n] ?? defaults[n]?.default ?? ""]));
    const labels = Object.fromEntries(names.map((n) => [n, defaults[n]?.description]).filter(([, d]) => d));
    this.fields = new SoulInputValues(names, given, labels, SoulParamField.places(current));
    this.box.replaceChildren(SoulDom.el("p", "text-xs font-medium text-slate-200", "Test run values"),
      SoulDom.el("p", "text-[11px] text-slate-500", names.length
        ? "Only for Save and run here. Real runs get them from their trigger, or from the user who starts them."
        : "Nothing to fill in: no step asks a value each run."),
      this.fields.box);
  }

  /* The values for Save and run; refuses empty ones, since the run could only fail. */
  values(name) {
    this.refresh(name);
    const values = this.fields.values();
    const names = this.names(this.workflows.current());
    const empty = names.filter((n) => !String(values[n] ?? "").trim());
    if (empty.length) throw new Error(`Fill in ${empty.join(", ")} under Test run values, then press Save and run again.`);
    return Object.fromEntries(names.map((n) => [n, values[n]]));
  }
}
