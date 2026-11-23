/* Soul > Triggers: the list's search, filters, sort and pages (soul_triggers.js keeps the owner filter and the rows).
   All in the page: the list is every trigger, already loaded. The choices stay while the page reloads the list
   (after a pause, an edit or a delete). */

const SOUL_TRIGGER_SORTS = {
  next: ["Next run, soonest", (a, b) => (a.next_run_at || "9999").localeCompare(b.next_run_at || "9999")],
  newest: ["Newest first", (a, b) => (b.created_at || "").localeCompare(a.created_at || "")],
  oldest: ["Oldest first", (a, b) => (a.created_at || "").localeCompare(b.created_at || "")],
  workflow: ["Workflow, A to Z", (a, b) => a.workflow_name.localeCompare(b.workflow_name)],
  kind: ["Kind (schedule, webhook, poll)", (a, b) => a.kind.localeCompare(b.kind) || a.workflow_name.localeCompare(b.workflow_name)],
};
const SOUL_TRIGGER_PAGE = 20;

class SoulTriggerListBar {
  constructor(onChange) {
    this.onChange = onChange; // draws the list again
    this.text = "";
    this.kind = "";
    this.status = "";
    this.sort = "next";
    this.page = 0;
  }

  /* The search box, the filters and the sort, in one bar; `owner`: the page's own filter (whose triggers). */
  element(owner) {
    const css = "rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100";
    const search = SoulDom.input("", { placeholder: "Find a trigger: workflow, schedule, action, owner…", value: this.text });
    search.wrap.classList.add("min-w-0", "flex-1");
    search.field.addEventListener("input", () => { this.text = search.field.value; this.page = 0; this.onChange(); });
    const pick = (options, key, title) => {
      const select = SoulDom.el("select", css);
      select.title = title;
      select.append(...options.map(([value, label]) => new Option(label, value)));
      select.value = this[key];
      select.addEventListener("change", () => { this[key] = select.value; this.page = 0; this.onChange(); });
      return select;
    };
    const bar = SoulDom.el("div", "flex flex-wrap items-end gap-2");
    bar.append(search.wrap, ...(owner ? [owner] : []),
      pick([["", "Every kind"], ["schedule", "Schedules"], ["webhook", "Webhooks"], ["poll", "Polls"]], "kind", "Kind"),
      pick([["", "Any state"], ["active", "Running"], ["paused", "Paused"], ["error", "With an error"]], "status", "State"),
      pick(Object.entries(SOUL_TRIGGER_SORTS).map(([key, [label]]) => [key, label]), "sort", "Sort"));
    return bar;
  }

  /* The triggers that match, sorted; then this page of them. */
  apply(triggers, ownerName) {
    const words = this.text.trim().toLowerCase();
    const states = { active: (t) => t.enabled, paused: (t) => !t.enabled, error: (t) => Boolean(t.last_error) };
    const matched = triggers.filter((t) => (!this.kind || t.kind === this.kind)
      && (!this.status || states[this.status](t))
      && (!words || SoulTriggerListBar.words(t, ownerName).includes(words)));
    matched.sort(SOUL_TRIGGER_SORTS[this.sort][1]);
    const pages = Math.max(1, Math.ceil(matched.length / SOUL_TRIGGER_PAGE));
    this.page = Math.min(this.page, pages - 1);
    const start = this.page * SOUL_TRIGGER_PAGE;
    return { shown: matched.slice(start, start + SOUL_TRIGGER_PAGE), total: matched.length, start, pages };
  }

  static words(trigger, ownerName) {
    const c = trigger.config || {};
    return [trigger.workflow_name, trigger.kind, c.cron, c.timezone, c.use, trigger.last_error,
      trigger.owner_id ? ownerName(trigger.owner_id) : "admins"].filter(Boolean).join(" ").toLowerCase();
  }

  /* "21–40 of 57" with Newer/Older-style buttons; nothing when everything fits on one page. */
  pager(result, all) {
    const line = SoulDom.el("div", "flex flex-wrap items-center justify-between gap-2");
    const what = result.total === all ? `${all} trigger${all === 1 ? "" : "s"}` : `${result.total} of ${all} triggers match`;
    const range = result.total > SOUL_TRIGGER_PAGE ? ` · showing ${result.start + 1}–${result.start + result.shown.length}` : "";
    line.appendChild(SoulDom.el("p", "text-[11px] text-slate-500", what + range));
    if (result.pages > 1) {
      const buttons = SoulDom.el("div", "flex items-center gap-2");
      const back = SoulDom.button("← Previous", () => { this.page -= 1; this.onChange(); });
      const next = SoulDom.button("Next →", () => { this.page += 1; this.onChange(); });
      back.disabled = this.page === 0;
      next.disabled = this.page >= result.pages - 1;
      buttons.append(back, SoulDom.el("span", "text-[11px] text-slate-400", `page ${this.page + 1} of ${result.pages}`), next);
      line.appendChild(buttons);
    }
    return line;
  }
}
