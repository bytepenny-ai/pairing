/* Plain fields for a workflow's inputs (the {{ input.<name> }} it reads), so nobody writes input JSON by hand.
   SoulPublishInputs: Publish's "What users fill in" (label, default value, required). SoulInputValues: a trigger's
   values, one field per input. Both keep what they don't show (other types, extra keys) as it was. */

const SOUL_FIELD_CSS = "w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100";

class SoulPublishInputs {
  /* reads: the names the workflow reads; inputs: the saved {name: {type, required, description, default}};
     places: {name: ["digest › task"]}, where each goes in the workflow. */
  constructor(reads, inputs, places = {}) {
    this.places = places;
    this.saved = inputs || {};
    this.names = [...new Set([...reads, ...Object.keys(this.saved)])];
    this.rows = {};
    this.box = SoulDom.el("div", "space-y-2 rounded-md border border-slate-700 px-3 py-2");
    this.box.appendChild(SoulDom.el("p", "text-xs font-medium text-slate-200", "What users fill in"));
    if (!this.names.length) {
      this.box.appendChild(SoulDom.el("p", "text-[11px] text-slate-500", "Nothing: this workflow reads no inputs."));
      return;
    }
    this.box.appendChild(SoulDom.el("p", "text-[11px] text-slate-500", "One field per input the workflow reads. The default is filled in for users, and for triggers."));
    for (const name of this.names) this.box.appendChild(this.row(name, this.saved[name] || {}, reads.includes(name)));
  }

  row(name, spec, read) {
    const row = SoulDom.el("div", "grid grid-cols-1 gap-1.5 rounded-md bg-slate-950/60 px-2 py-2 sm:grid-cols-[7rem_1fr_8rem_auto] sm:items-center");
    const label = SoulDom.el("input", SOUL_FIELD_CSS);
    label.placeholder = "What it is, e.g. Topic";
    label.value = spec.description || "";
    const value = SoulDom.el("input", SOUL_FIELD_CSS);
    value.placeholder = "Default";
    value.value = spec.default ?? "";
    const required = SoulDom.checkbox("Required", spec.required ?? true);
    row.append(SoulDom.el("span", `font-mono text-xs ${read ? "text-slate-200" : "text-slate-500 line-through"}`, name), label, value, required.wrap);
    if (!read) row.title = "The workflow doesn't read this one anymore: it's kept, but you can leave it.";
    const goes = this.places[name]?.length ? `Goes into: ${this.places[name].join(", ")}` : "Not used by any step now";
    row.appendChild(SoulDom.el("span", "text-[11px] text-slate-500 sm:col-span-4", goes));
    this.rows[name] = { label, value, required: required.field };
    return row;
  }

  values() {
    return Object.fromEntries(this.names.map((name) => {
      const { label, value, required } = this.rows[name];
      const typed = value.value.trim();
      return [name, { ...this.saved[name], type: this.saved[name]?.type || "string", description: label.value.trim(),
        required: required.checked, default: typed === "" ? null : typed }];
    }));
  }
}

class SoulInputValues {
  /* names: the inputs to ask for; given: the values so far ({name: value}); labels: {name: "Topic …"} if known;
     places: {name: ["digest › task"]}, where each goes in the workflow. */
  constructor(names, given, labels = {}, places = {}) {
    this.given = { ...(given || {}) };
    this.fields = {};
    this.box = SoulDom.el("div", "space-y-2");
    for (const name of names) {
      const field = SoulDom.input(labels[name] ? `${name}: ${labels[name]}` : name, { value: SoulInputValues.text(this.given[name]) });
      this.fields[name] = field.field;
      if (places[name]?.length) field.wrap.appendChild(SoulDom.el("span", "mt-0.5 block text-[11px] text-slate-500", `Goes into: ${places[name].join(", ")}`));
      this.box.appendChild(field.wrap);
    }
  }

  static text(value) {
    return value === undefined || value === null ? "" : typeof value === "string" ? value : JSON.stringify(value);
  }

  values() { // typed text stays text; other keys of the input are kept
    const input = { ...this.given };
    for (const [name, field] of Object.entries(this.fields)) input[name] = field.value.trim();
    return input;
  }
}
