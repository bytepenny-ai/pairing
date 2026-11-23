/* Soul > Triggers: "Who sees its runs" (a trigger's groups). Ticked groups' members find the trigger's runs in
   Automations > My runs; "Every user" is Soul's "*"; nothing ticked: only admins, in Soul > Runs. */

class SoulGroupPicker {
  static build(groups, chosen) {
    const picked = new Set(chosen || []);
    const box = SoulDom.el("div", "space-y-1 rounded-md border border-slate-700 px-3 py-2");
    box.append(SoulDom.el("p", "text-xs font-medium text-slate-200", "Who sees its runs"),
      SoulDom.el("p", "text-[11px] text-slate-500", "Their members find its runs in Automations > My runs. None ticked: only admins see them, in Soul > Runs."));
    const ticks = [];
    for (const [value, label] of [["*", "Every user"], ...groups.map((g) => [g.id, `${g.name} (${g.member_ids.length})`])]) {
      const tick = SoulDom.checkbox(label, picked.has(value));
      tick.field.value = value;
      ticks.push(tick.field);
      box.appendChild(tick.wrap);
    }
    const everyone = ticks[0];
    const sync = () => ticks.slice(1).forEach((t) => { t.disabled = everyone.checked; });
    everyone.addEventListener("change", sync);
    sync();
    const values = () => (everyone.checked ? ["*"] : ticks.slice(1).filter((t) => t.checked).map((t) => t.value));
    return { box, values };
  }

  /* A trigger's audience in words, for its row. */
  static words(groups, names) {
    if (!groups?.length) return "";
    return groups.includes("*") ? "every user" : groups.map((id) => names[id] || "a removed group").join(", ");
  }
}
