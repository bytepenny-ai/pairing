/* What a login can reach, from Soul's Test (services/access_check.py): one chip per area, ✓ can, ✗ no permission,
   ? not checked. Shown under a Test's answer, and on an account's row from its last Test (meta.access). */

class SoulAccess {
  static STYLES = {
    yes: ["✓", "border-emerald-500/40 text-emerald-400"],
    no: ["✗", "border-red-500/40 text-red-400"],
    unknown: ["?", "border-slate-600 text-slate-400"],
  };

  static list(access) {
    const box = SoulDom.el("div", "mt-1 flex flex-wrap gap-1");
    for (const area of access || []) {
      const [mark, style] = SoulAccess.STYLES[area.status] || SoulAccess.STYLES.unknown;
      const chip = SoulDom.el("span", `rounded-full border px-2 py-0.5 text-[10px] ${style}`, `${mark} ${area.title}`);
      const why = area.status === "yes" ? "can" : area.status === "no" ? "no permission" : `not checked: ${area.note}`;
      chip.title = `${area.title}: ${why}${area.on ? ` (checked on ${area.on})` : ""}`;
      box.appendChild(chip);
    }
    return box;
  }

  /* An account's row: its last Test's areas, and when that was. */
  static saved(meta) {
    const access = meta?.access;
    if (!access?.results?.length) return null;
    const box = SoulDom.el("div", "space-y-0.5");
    box.append(SoulAccess.list(access.results),
      SoulDom.el("p", "text-[10px] text-slate-500", `access as of ${SoulDom.time(access.checked_at)} · Edit > Test to check again`));
    return box;
  }
}
