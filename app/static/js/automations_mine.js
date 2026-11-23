/* Automations > Schedules and Approvals: the signed-in user's own things in Soul (My connectors: soul_connectors.js). */

class AutoSchedules {
  async load() {
    const [schedules, automations] = await Promise.all([SoulApi.get("schedules"), SoulApi.get("automations")]);
    const titles = Object.fromEntries(automations.map((a) => [a.workflow_name, a.title]));
    document.getElementById("auto-schedule-list").replaceChildren(...(schedules.length ? schedules.map((s) => {
      const row = SoulDom.el("div", "flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900 px-4 py-2.5");
      const text = SoulDom.el("div", "min-w-0");
      text.append(SoulDom.el("p", "text-sm text-slate-200 truncate", titles[s.workflow_name] || s.workflow_name),
        SoulDom.el("p", "text-[11px] text-slate-500", `${s.config.cron} (${s.config.timezone}) · next ${SoulDom.time(s.next_run_at)}`));
      if (s.last_error) text.appendChild(SoulDom.el("p", "text-[11px] text-red-400", s.last_error));
      row.append(text, SoulDom.button("Delete", async () => { await SoulApi.del(`schedules/${s.id}`); await this.load(); }, "danger"));
      return row;
    }) : [SoulDom.el("p", "text-xs text-slate-500", "No schedules.")]));
    this.form(automations);
  }

  form(automations) {
    const box = document.getElementById("auto-schedule-form");
    if (!automations.length) { box.replaceChildren(SoulDom.el("p", "text-xs text-slate-500", "No automations to schedule yet.")); return; }
    const select = SoulDom.el("select", "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100");
    for (const a of automations) select.appendChild(new Option(a.title, a.workflow_name));
    const pick = SoulDom.el("label", "block text-xs text-slate-400", "Automation");
    pick.appendChild(select);
    const cron = SoulDom.input("When (cron: minute hour day month weekday)", { value: "0 8 * * 1-5" });
    cron.wrap.appendChild(SoulDom.el("span", "block mt-0.5 text-[11px] text-slate-500", "0 8 * * 1-5 = 08:00 on weekdays; 30 17 * * 5 = Fridays 17:30"));
    const zone = SoulDom.input("Time zone", { value: "UTC" });
    zone.wrap.appendChild(SoulDom.el("span", "block mt-0.5 text-[11px] text-slate-500", "UTC is GMT+0; for local time use a name like Europe/London"));
    const formEl = SoulDom.el("div");
    let form;
    const show = () => {
      form = new AutoForm(automations.find((a) => a.workflow_name === select.value)?.inputs);
      formEl.replaceChildren(form.wrap);
    };
    select.addEventListener("change", show);
    show();
    box.replaceChildren(SoulDom.el("h3", "text-sm font-semibold text-slate-200", "Add a schedule"), pick, cron.wrap, zone.wrap, formEl,
      SoulDom.button("Add schedule", async () => {
        const timezone = zone.field.value.trim() || "UTC";
        await SoulApi.post("schedules", { workflow: select.value, cron: cron.field.value.trim(), timezone, input: form.values() });
        await this.load();
      }, "primary"));
  }
}

class AutoApprovals {
  constructor(page) { this.page = page; }

  async load() {
    const pending = await SoulApi.get("approvals");
    this.page.setCount("approvals", pending.length);
    document.getElementById("auto-approval-list").replaceChildren(...(pending.length ? pending.map((a) => {
      const card = SoulDom.el("div", "rounded-lg border border-warning-500/40 bg-slate-900 px-4 py-3 space-y-2");
      card.append(
        SoulDom.el("p", "text-sm text-slate-200", `An agent wants to use ${a.tool}`),
        SoulDom.el("p", "text-[11px] text-slate-500", `${SoulDom.time(a.created_at)}${a.for_admins ? " · asked of admins" : ""} · run ${a.run_id}`),
        SoulDom.json(a.arguments),
      );
      const note = SoulDom.input("Note (optional)");
      const row = SoulDom.el("div", "flex gap-2");
      const decide = (choice) => async () => {
        await SoulApi.post(`approvals/${a.id}/${choice}`, { note: note.field.value.trim() });
        await this.load();
      };
      row.append(SoulDom.button("Approve", decide("approve"), "primary"), SoulDom.button("Reject", decide("reject"), "danger"));
      card.append(note.wrap, row);
      return card;
    }) : [SoulDom.el("p", "text-xs text-slate-500", "Nothing is waiting for you.")]));
  }
}
