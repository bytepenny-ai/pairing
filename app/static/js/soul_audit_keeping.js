/* Soul > Audit log > "Keeping the log": check the hash chain on demand, and set how long entries stay in the
   database. Older ones are archived to compressed monthly files on Soul's server, then removed (each day, or now). */

const SOUL_AUDIT_RETENTION = [[90, "90 days"], [180, "6 months"], [365, "1 year"], [730, "2 years"], [1825, "5 years"], [0, "Forever"]];

class SoulAuditKeeping {
  constructor(onArchived) {
    this.onArchived = onArchived;
    this.box = SoulDom.el("div", "space-y-3 rounded-lg border border-slate-800 bg-slate-900 px-4 py-3");
  }

  async load() {
    const state = await SoulApi.get("audit/retention");
    const head = SoulDom.el("div", "flex items-center gap-1.5");
    head.append(SoulDom.el("p", "text-xs font-medium text-slate-200", "Keeping the log"), SoulConnectorHelp.link({
      title: "the audit log", tip: "How the log is kept", heading: "Keeping the audit log", paragraphs: true, help: [
        "Every entry's fingerprint (hash) covers the one before it, so changing or removing an entry shows. Check the chain runs that check over the whole log in the database.",
        "Entries older than the time chosen here are first written to compressed monthly files on Soul's server (data/audit-archive), then removed from the database, once a day. The chain check then starts after the last archived entry, whose fingerprint is kept.",
        "If the chain is broken, nothing past the break is archived, so the evidence stays. Back up the archive folder with Soul's server: it's the only copy of older entries.",
      ],
    }));
    const result = SoulDom.el("p", "text-[11px]");
    const check = SoulDom.button("Check the chain", async () => {
      result.className = "text-[11px] text-slate-400";
      result.textContent = "Checking…";
      const done = await SoulApi.post("audit/verify");
      result.className = `text-[11px] ${done.ok ? "text-emerald-400" : "text-red-400"}`;
      result.textContent = done.ok
        ? `Intact: ${done.checked.toLocaleString()} entries checked${done.from_seq ? ` (after archived entry #${done.from_seq})` : ""}.`
        : `Broken at entry #${done.first_break}: the log was changed after it was written. Nothing past it will be archived.`;
    });
    const keep = SoulDom.el("select", "rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100");
    for (const [days, label] of SOUL_AUDIT_RETENTION) keep.appendChild(new Option(label, String(days)));
    if (![...keep.options].some((o) => o.value === String(state.retention_days))) keep.appendChild(new Option(`${state.retention_days} days`, String(state.retention_days)));
    keep.value = String(state.retention_days);
    const mark = SoulDom.savedMark();
    const keepRow = SoulDom.el("div", "flex flex-wrap items-center gap-2");
    keepRow.append(SoulDom.el("span", "text-xs text-slate-400", "Keep entries in the database for"), keep,
      SoulDom.button("Save", async () => { await SoulApi.put("audit/retention", { days: Number(keep.value) }); mark.show("Saved"); }), mark);
    const archived = state.archived
      ? `${state.archived.toLocaleString()} older entries archived so far${state.pruned_at ? `, last on ${SoulDom.time(state.pruned_at)}` : ""}.`
      : "Nothing archived yet.";
    const files = state.archives.length
      ? `Archive files on Soul's server: ${state.archives.map((a) => `${a.name} (${Math.max(1, Math.round(a.bytes / 1024))} KB)`).join(", ")}.`
      : "";
    const now = SoulDom.button("Archive and clean now", async () => {
      if (!confirm("Archive entries older than the time kept, and remove them from the database now?")) return;
      const after = await SoulApi.post("audit/archive-now");
      SoulDom.notice(`${(after.archived - state.archived).toLocaleString()} entries archived.`);
      await this.load();
      await this.onArchived();
    });
    const checkRow = SoulDom.el("div", "flex flex-wrap items-center gap-2");
    checkRow.append(check, now);
    this.box.replaceChildren(head, checkRow, result, keepRow,
      SoulDom.el("p", "text-[11px] text-slate-500", `${archived} ${files}`.trim()));
  }
}
