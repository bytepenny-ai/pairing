/* The AI settings (temperature, reply length...) as number fields, for an AI route (soul_route_form.js). An empty field is left to the default. show(): only the ones the
   chosen provider takes. */

class AiSettingsFields {
  static DEFS = [
    { key: "temperature", label: "Temperature", min: 0, max: 2, step: 0.05, help: "Higher: more varied and creative. Lower: more focused and predictable." },
    { key: "top_p", label: "Top P", min: 0, max: 1, step: 0.01, help: "Picks only among the likeliest words that together reach this share. Usually change this or the temperature, not both." },
    { key: "top_k", label: "Top K", min: 1, max: 200, step: 1, help: "Picks only among this many of the likeliest words." },
    { key: "repeat_penalty", label: "Repeat penalty", min: 0, max: 2, step: 0.05, help: "Above 1 discourages repeating the same words. 1: no penalty." },
    { key: "presence_penalty", label: "Presence penalty", min: -2, max: 2, step: 0.1, help: "Above 0 nudges toward new words and topics." },
    { key: "frequency_penalty", label: "Frequency penalty", min: -2, max: 2, step: 0.1, help: "Above 0 makes a word rarer the more it was used." },
    { key: "max_tokens", label: "Longest reply (tokens)", min: 32, max: 8192, step: 1, help: "The reply stops there. When a model reasons first, its reasoning counts too, so leave room." },
    { key: "seed", label: "Seed", min: 0, max: 2147483647, step: 1, help: "The same number gives more repeatable answers. Empty: a new one each time." },
  ];

  constructor(values, { limits = {}, empty = "Model's default" } = {}) {
    this.el = document.createElement("div");
    this.el.className = "grid grid-cols-2 items-end gap-2 sm:grid-cols-4";
    this.parts = AiSettingsFields.DEFS.map((base) => {
      const def = { ...base, ...(limits[base.key] || {}) };
      const wrap = document.createElement("label");
      wrap.className = "block text-xs text-slate-400";
      wrap.title = def.help;
      const field = document.createElement("input");
      Object.assign(field, { type: "number", min: def.min, max: def.max, step: "any", placeholder: empty,
        className: "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100" });
      wrap.append(def.label, field);
      this.el.appendChild(wrap);
      return { def, wrap, field, max: def.max };
    });
    this.fill(values);
  }

  fill(values) {
    for (const { def, field } of this.parts) field.value = values?.[def.key] ?? "";
  }

  /* names: the settings the provider takes (missing: all of them). */
  show(names, maxTemperature = 2) {
    for (const part of this.parts) {
      part.wrap.classList.toggle("hidden", Boolean(names) && !names.includes(part.def.key));
      if (part.def.key === "temperature") part.field.max = part.max = maxTemperature;
    }
  }

  /* The visible fields; empty ones are null. Throws on a value out of range. */
  values() {
    return Object.fromEntries(this.parts.map(({ def, wrap, field, max }) => {
      if (wrap.classList.contains("hidden") || (field.value.trim() === "" && !field.validity.badInput)) return [def.key, null];
      const value = Number(field.value);
      const whole = def.step === 1 && !Number.isInteger(value);
      if (field.validity.badInput || whole || value < def.min || value > max) {
        throw new Error(`${def.label}: use a ${def.step === 1 ? "whole " : ""}number from ${def.min} to ${max}.`);
      }
      return [def.key, value];
    }));
  }

  /* "temperature 0.2, longest reply 500": the set ones, for a list. */
  static text(values) {
    return AiSettingsFields.DEFS.filter((d) => values?.[d.key] != null)
      .map((d) => `${d.label.replace(" (tokens)", "").toLowerCase()} ${values[d.key]}`).join(", ");
  }
}
