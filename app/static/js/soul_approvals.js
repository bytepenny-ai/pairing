/* Soul > Approvals (admins): every change an agent asked to make, whoever it waits for (Soul's /api/approvals). A
   user decides their own in Automations > Approvals; here an admin can decide any of them, e.g. when that user is
   away, and Soul's audit log names whom it was decided for. */

const SOUL_APPROVAL_PAGE = 10; // each card shows its arguments: ten fit a screen or two

class SoulApprovals {
  constructor(page) {
    this.page = page;
    this.listEl = document.getElementById("soul-approval-list");
    this.status = "pending";
    this.find = { text: "", workflow: "", waiting: "", result: "", sort: "newest" }; // the bar's choices (kept on reload)
    this.pageNo = 0; // pages of SOUL_APPROVAL_PAGE cards
  }

  async load() {
    const [approvals, users] = await Promise.all([
      SoulApi.get(`approvals?status=${this.status === "pending" ? "pending" : "all"}`),
      api("/api/settings/users").catch(() => []),
    ]);
    this.names = Object.fromEntries(users.map((u) => [u.id, u.username]));
    const shown = this.status === "pending" ? approvals : approvals.filter((a) => a.status !== "pending");
    if (this.status === "pending") SoulApprovals.setCount(approvals.length);
    const tabs = SoulDom.el("div", "flex w-fit rounded-md border border-slate-700 p-0.5 text-xs");
    for (const [key, label] of [["pending", "Waiting"], ["decided", "Decided"]]) {
      const tab = SoulDom.el("button", "rounded px-2.5 py-1 " + (key === this.status ? "bg-slate-700 text-slate-100" : "text-slate-400 hover:text-slate-200"), label);
      tab.type = "button";
      tab.addEventListener("click", () => { this.status = key; this.pageNo = 0; this.load().catch((error) => SoulDom.error(error.message)); });
      tabs.appendChild(tab);
    }
    this.shown = shown;
    this.cards = SoulDom.el("div", "space-y-3");
    this.count = SoulDom.el("p", "text-[11px] text-slate-500");
    this.pager = SoulDom.el("div");
    this.listEl.replaceChildren(tabs, this.bar(shown), this.count, this.cards, this.pager);
    this.draw();
  }

  /* Search, workflow, whom it waits for, the result (decided ones), and the order. */
  bar(approvals) {
    const css = "rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100";
    const search = SoulDom.input("", { placeholder: "Find: tool, workflow, arguments, user, note…", value: this.find.text });
    search.wrap.classList.add("min-w-0", "flex-1");
    search.field.addEventListener("input", () => { this.find.text = search.field.value; this.pageNo = 0; this.draw(); });
    const pick = (key, options, title) => {
      const select = SoulDom.el("select", css);
      select.title = title;
      select.append(...options.map(([value, label]) => new Option(label, value)));
      select.value = options.some(([value]) => value === this.find[key]) ? this.find[key] : options[0][0];
      this.find[key] = select.value;
      select.addEventListener("change", () => { this.find[key] = select.value; this.pageNo = 0; this.draw(); });
      return select;
    };
    const workflows = [...new Set(approvals.map((a) => a.workflow).filter(Boolean))].sort();
    const users = [...new Set(approvals.map((a) => a.waiting_for).filter(Boolean))];
    const bar = SoulDom.el("div", "flex flex-wrap items-end gap-2");
    bar.append(search.wrap,
      pick("workflow", [["", "Every workflow"], ...workflows.map((w) => [w, w])], "Workflow"),
      pick("waiting", [["", "Waits for anyone"], ["admins", "Any admin"], ...users.map((id) => [id, this.names[id] || id])], "Whom it waits for"));
    if (this.status !== "pending") bar.appendChild(pick("result", [["", "Approved or rejected"], ["approved", "Approved"], ["rejected", "Rejected"]], "Result"));
    bar.appendChild(pick("sort", [["newest", "Newest first"], ["oldest", "Oldest first"]], "Order"));
    return bar;
  }

  /* The cards that match the bar. */
  draw() {
    const f = this.find;
    const words = f.text.trim().toLowerCase();
    const text = (a) => [a.tool, a.workflow, JSON.stringify(a.arguments), a.waiting_for && this.names[a.waiting_for], a.decided_by, a.note]
      .filter(Boolean).join(" ").toLowerCase();
    const matched = this.shown.filter((a) => (!words || text(a).includes(words))
      && (!f.workflow || a.workflow === f.workflow)
      && (!f.waiting || (f.waiting === "admins" ? !a.waiting_for : a.waiting_for === f.waiting))
      && (this.status === "pending" || !f.result || a.status === f.result));
    matched.sort((a, b) => (f.sort === "oldest" ? 1 : -1) * (a.created_at || "").localeCompare(b.created_at || ""));
    const pages = Math.max(1, Math.ceil(matched.length / SOUL_APPROVAL_PAGE));
    this.pageNo = Math.min(this.pageNo, pages - 1);
    const start = this.pageNo * SOUL_APPROVAL_PAGE;
    const page = matched.slice(start, start + SOUL_APPROVAL_PAGE);
    const empty = !this.shown.length ? (this.status === "pending" ? "Nothing is waiting for a decision." : "No decisions yet.") : "Nothing matches.";
    this.cards.replaceChildren(...(page.length ? page.map((a) => this.card(a)) : [SoulDom.el("p", "text-xs text-slate-500", empty)]));
    const what = matched.length === this.shown.length ? "" : `${matched.length} of ${this.shown.length} match`;
    const range = pages > 1 ? `showing ${start + 1}–${start + page.length}` : "";
    this.count.textContent = [what, range].filter(Boolean).join(" · ");
    this.pager.replaceChildren();
    if (pages > 1) {
      const row = SoulDom.el("div", "flex items-center justify-end gap-2");
      const back = SoulDom.button("← Previous", () => { this.pageNo -= 1; this.draw(); this.listEl.scrollIntoView({ block: "start" }); });
      const next = SoulDom.button("Next →", () => { this.pageNo += 1; this.draw(); this.listEl.scrollIntoView({ block: "start" }); });
      back.disabled = this.pageNo === 0;
      next.disabled = this.pageNo >= pages - 1;
      row.append(back, SoulDom.el("span", "text-[11px] text-slate-400", `page ${this.pageNo + 1} of ${pages}`), next);
      this.pager.appendChild(row);
    }
  }

  /* The Approvals item in the menu shows how many wait. */
  static setCount(count) {
    const button = document.querySelector('.soul-nav-btn[data-view="approvals"]');
    if (!button) return;
    button.querySelector(".soul-count")?.remove();
    if (count) button.appendChild(SoulDom.el("span", "soul-count ml-auto rounded-full bg-warning-500/20 px-1.5 text-[10px] text-warning-400", String(count)));
  }

  card(approval) {
    const box = SoulDom.el("div", "rounded-lg border border-slate-800 bg-slate-900 px-4 py-3 space-y-2");
    const head = SoulDom.el("div", "flex flex-wrap items-center justify-between gap-2");
    head.append(SoulDom.el("p", "text-sm text-slate-200", `${approval.tool}${approval.workflow ? ` · ${approval.workflow}` : ""}`),
      SoulDom.statusChip(approval.status));
    const who = approval.waiting_for ? `waits for ${this.names[approval.waiting_for] || approval.waiting_for}` : "waits for any admin";
    const meta = SoulDom.el("p", "text-[11px] text-slate-500", `${who} · asked ${SoulDom.time(approval.created_at)}`);
    const runLink = SoulDom.el("button", "text-[11px] text-brand-400 hover:text-brand-300 underline underline-offset-2", "Open its run");
    runLink.type = "button";
    runLink.addEventListener("click", () => this.page.show("runs", approval.run_id));
    const args = SoulDom.el("pre", "max-h-48 overflow-auto rounded bg-slate-950 px-2.5 py-2 text-[11px] text-slate-300", JSON.stringify(approval.arguments, null, 2));
    box.append(head, meta, args, runLink);
    if (approval.status !== "pending") {
      const decided = `${approval.status} by ${approval.decided_by || "?"} ${approval.decided_at ? SoulDom.time(approval.decided_at) : ""}`;
      box.appendChild(SoulDom.el("p", "text-[11px] text-slate-400", decided + (approval.note ? ` · "${approval.note}"` : "")));
      return box;
    }
    const note = SoulDom.input("Note (optional)", { placeholder: approval.waiting_for ? "e.g. decided while the user is away" : "" });
    const decide = (choice) => async () => {
      if (approval.waiting_for && !confirm(`This waits for ${this.names[approval.waiting_for] || "a user"}. ${choice === "approve" ? "Approve" : "Reject"} it yourself?`)) return;
      await SoulApi.post(`approvals/${approval.id}/${choice}`, { note: note.field.value.trim() });
      await this.load();
      SoulDom.notice(choice === "approve" ? "Approved: the run goes on." : "Rejected: the agent is told no.");
    };
    const buttons = SoulDom.el("div", "flex flex-wrap gap-2");
    buttons.append(SoulDom.button("Approve", decide("approve"), "primary"), SoulDom.button("Reject", decide("reject"), "danger"));
    box.append(note.wrap, buttons);
    return box;
  }
}
