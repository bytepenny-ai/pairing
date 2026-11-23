/* A text field that opens its whole list on focus and narrows it as you type (a model picker: OpenRouter has
   hundreds). Arrow keys move, Enter picks, Esc closes. Standalone (no other script needed); text only: options are
   set as text, never as HTML. Used by the route forms (soul_route_form.js, soul_gateway_org.js) and Organization
   settings' default model (org_settings.js).

     const picker = new SearchSelect(input, { onPick: (value) => ... });
     picker.setOptions(["model-a", { value: "model-b", label: "Model B", hint: "$0.12 in" }]); */

class SearchSelect {
  constructor(input, { onPick = null, emptyText = "No match" } = {}) {
    this.input = input;
    this.onPick = onPick;
    this.emptyText = emptyText;
    this.options = [];
    this.active = -1;
    const wrap = document.createElement("div");
    wrap.className = "relative";
    input.replaceWith(wrap);
    wrap.appendChild(input);
    input.autocomplete = "off";
    this.list = document.createElement("div");
    this.list.className = "absolute left-0 right-0 z-30 mt-1 hidden max-h-64 overflow-y-auto rounded-md border border-slate-700 bg-slate-900 py-1 shadow-xl";
    wrap.appendChild(this.list);
    input.addEventListener("focus", () => { // empty on focus: the whole list shows; the old value is the hint
      this.kept = input.value;
      if (this.kept) input.placeholder = this.kept;
      input.value = "";
      this.open("");
    });
    input.addEventListener("input", () => this.open(input.value));
    input.addEventListener("keydown", (event) => this.key(event));
    input.addEventListener("blur", () => setTimeout(() => this.close(true), 150));
  }

  setOptions(options) {
    this.options = options.map((o) => (typeof o === "string" ? { value: o, label: o } : { label: o.value, ...o }));
    if (!this.list.classList.contains("hidden")) this.open(this.input.value === this.kept ? "" : this.input.value);
  }

  shown(filter) {
    const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return this.options.filter((o) => words.every((w) => `${o.label} ${o.value}`.toLowerCase().includes(w)));
  }

  open(filter) {
    this.matches = this.shown(filter);
    this.active = -1;
    this.list.replaceChildren();
    if (!this.matches.length) {
      const none = document.createElement("p");
      none.className = "px-3 py-1.5 text-xs text-slate-500";
      none.textContent = this.options.length ? this.emptyText : "Loading…";
      this.list.appendChild(none);
    }
    this.matches.slice(0, 300).forEach((option, index) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800";
      const label = document.createElement("span");
      label.className = "truncate font-mono";
      label.textContent = option.label;
      row.appendChild(label);
      if (option.hint) {
        const hint = document.createElement("span");
        hint.className = "shrink-0 text-[11px] text-slate-500";
        hint.textContent = option.hint;
        row.appendChild(hint);
      }
      row.addEventListener("mousedown", (event) => { event.preventDefault(); this.pick(index); });
      this.list.appendChild(row);
    });
    this.list.classList.remove("hidden");
  }

  pick(index) {
    const option = this.matches[index];
    if (!option) return;
    this.input.value = option.value;
    this.kept = option.value;
    this.close(false);
    this.input.dispatchEvent(new Event("input", { bubbles: true })); // listeners see the new value
    this.list.classList.add("hidden");
    this.onPick?.(option.value);
  }

  close(restore) {
    this.list.classList.add("hidden");
    if (restore && !this.input.value.trim() && this.kept) this.input.value = this.kept; // left without a choice
  }

  key(event) {
    if (this.list.classList.contains("hidden") && event.key === "ArrowDown") return this.open(this.input.value);
    const rows = [...this.list.querySelectorAll("button")];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      this.active = Math.max(0, Math.min(rows.length - 1, this.active + (event.key === "ArrowDown" ? 1 : -1)));
      rows.forEach((row, i) => row.classList.toggle("bg-slate-800", i === this.active));
      rows[this.active]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && this.active >= 0) {
      event.preventDefault();
      this.pick(this.active);
    } else if (event.key === "Escape") {
      this.close(true);
    }
  }
}
