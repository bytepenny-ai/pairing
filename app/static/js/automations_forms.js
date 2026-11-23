/* Forms built from an automation's inputs (Soul's published inputs: name -> {type, required, description, default}),
   shared by Automations and Schedules (automations.js, automations_mine.js). */

class AutoForm {
  constructor(inputs) {
    this.fields = {};
    this.wrap = SoulDom.el("div", "space-y-3");
    for (const [name, spec] of Object.entries(inputs || {})) {
      const label = `${name}${spec.required ? " *" : ""}`;
      if (spec.type === "boolean") {
        const row = SoulDom.el("label", "flex items-center gap-2 text-xs text-slate-300");
        const box = SoulDom.el("input");
        box.type = "checkbox";
        box.checked = Boolean(spec.default);
        row.append(box, document.createTextNode(spec.description || name));
        this.fields[name] = { spec, read: () => box.checked };
        this.wrap.appendChild(row);
        continue;
      }
      const structured = spec.type === "object" || spec.type === "array";
      const input = SoulDom.input(label, {
        type: structured ? "textarea" : spec.type === "number" || spec.type === "integer" ? "number" : "text",
        placeholder: spec.description || "",
        value: spec.default == null ? "" : structured ? JSON.stringify(spec.default) : String(spec.default),
      });
      if (structured) input.field.classList.replace("min-h-[14rem]", "min-h-[5rem]");
      if (spec.description && !structured) input.wrap.appendChild(SoulDom.el("span", "block mt-0.5 text-[11px] text-slate-500", spec.description));
      this.fields[name] = { spec, read: () => this.parse(name, spec, input.field.value) };
      this.wrap.appendChild(input.wrap);
    }
  }

  parse(name, spec, raw) {
    const text = raw.trim();
    if (text === "") return null;
    if (spec.type === "number" || spec.type === "integer") return Number(text);
    if (spec.type === "object" || spec.type === "array") {
      try { return JSON.parse(text); } catch (_) { throw new Error(`${name} must be valid JSON`); }
    }
    return text;
  }

  values() {
    const values = {};
    for (const [name, field] of Object.entries(this.fields)) {
      const value = field.read();
      if (value === null || value === "") {
        if (field.spec.required) throw new Error(`Fill in ${name}`);
        continue;
      }
      values[name] = value;
    }
    return values;
  }
}
