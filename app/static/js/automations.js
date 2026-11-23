/* The Automations page (automations.html): tabs, Soul's health, and the list of automations to run. Everything goes
   to Soul as the signed-in user through /api/soul/me/ (routers/soul_me.py). */

SoulApi.base = "/api/soul/me/";

class AutoList {
  constructor(page) { this.page = page; }

  async load() {
    const automations = await SoulApi.get("automations");
    document.getElementById("auto-list").replaceChildren(...(automations.length ? automations.map((a) => this.card(a)) :
      [SoulDom.el("p", "text-xs text-slate-500", "No automations yet. Your admins publish them in Soul.")]));
  }

  card(automation) {
    const card = SoulDom.el("details", "rounded-lg border border-slate-800 bg-slate-900 px-4 py-3");
    const summary = SoulDom.el("summary", "cursor-pointer list-none");
    summary.append(SoulDom.el("p", "text-sm font-medium text-slate-100", automation.title));
    if (automation.description) summary.append(SoulDom.el("p", "text-xs text-slate-400", automation.description));
    if (automation.tool_name) summary.append(SoulDom.el("p", "text-[11px] text-brand-500", "Also available in chats with tools on"));
    const how = AutoList.howOften(automation);
    if (how) summary.append(SoulDom.el("p", "text-[11px] text-slate-500", how));
    const form = new AutoForm(automation.inputs);
    const body = SoulDom.el("div", "mt-3 space-y-3");
    if (automation.next_run_at) { // at the limit: Soul refuses a run until then
      body.append(SoulDom.el("p", "text-xs text-warning-400", `You've reached the limit. You can run it again after ${SoulDom.time(automation.next_run_at)}.`));
      card.append(summary, body);
      return card;
    }
    body.append(form.wrap, SoulDom.button("Run", async () => {
      const run = await SoulApi.post("runs", { workflow: automation.workflow_name, input: form.values() });
      SoulDom.notice(`Started: "${automation.title}". You'll find the result under My runs.`);
      this.page.show("runs", run.id);
    }, "primary"));
    card.append(summary, body);
    return card;
  }

  /* The run mode in words; once it's done the card is gone (the result is in My runs). */
  static howOften(automation) {
    if (automation.run_mode === "once_per_user") return "Run it once: it leaves this list when your run succeeds.";
    if (automation.run_mode === "once_for_group") return "One run for the whole group: it leaves the list when anyone's run succeeds.";
    if (automation.limit_runs) return `Up to ${automation.limit_runs} run${automation.limit_runs === 1 ? "" : "s"} per ${automation.limit_per}.`;
    return "";
  }
}

class AutomationsPage {
  static VIEWS = ["automations", "runs", "connections", "schedules", "approvals"];

  constructor() {
    this.views = {
      automations: new AutoList(this),
      runs: new SoulRuns("auto-run-list", false),
      connections: new SoulConnectorCards("auto-connection-list", true),
      schedules: new AutoSchedules(),
      approvals: new AutoApprovals(this),
    };
    document.querySelectorAll(".auto-tab").forEach((b) => b.addEventListener("click", () => this.show(b.dataset.view)));
  }

  async start() {
    const params = new URLSearchParams(location.search);
    if (params.has("oauth") || params.has("oauth_error")) history.replaceState(null, "", location.pathname + location.hash);
    if (!(await this.soulAnswers())) return;
    const wanted = location.hash.slice(1);
    await this.show(AutomationsPage.VIEWS.includes(wanted) ? wanted : "automations");
    if (params.get("oauth_error")) SoulDom.error(`Connecting didn't work: ${params.get("oauth_error")}`);
    if (params.get("oauth") === "connected") SoulDom.notice("Connected: your account is ready.");
    if (wanted !== "approvals") this.views.approvals.load().catch(() => {}); // the count on its tab
  }

  /* Soul is linked (else this page isn't shown) but may be down: then say so instead of failing tab by tab. */
  async soulAnswers() {
    try {
      await api("/api/soul/me/health");
      return true;
    } catch (_) {
      document.getElementById("soul-offline").classList.remove("hidden");
      document.querySelectorAll(".auto-tab").forEach((b) => { b.disabled = true; b.classList.add("opacity-50"); });
      return false;
    }
  }

  async show(name, arg) {
    history.replaceState(null, "", `#${name}`);
    document.querySelectorAll(".auto-tab").forEach((b) => {
      const active = b.dataset.view === name;
      b.classList.toggle("bg-slate-800", active);
      b.classList.toggle("text-slate-100", active);
    });
    for (const view of AutomationsPage.VIEWS) document.getElementById(`auto-view-${view}`).classList.toggle("hidden", view !== name);
    SoulDom.error("");
    try {
      await this.views[name].load(arg);
    } catch (error) {
      if (error.status === 502) document.getElementById("soul-offline").classList.remove("hidden");
      else SoulDom.error(error.message);
    }
  }

  setCount(view, count) {
    const badge = document.querySelector(`[data-count="${view}"]`);
    badge.textContent = String(count);
    badge.classList.toggle("hidden", !count);
  }
}

new AutomationsPage().start();
