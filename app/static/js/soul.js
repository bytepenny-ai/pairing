/* The Soul page (soul.html): the left nav, the Connect view (Soul's address and token, routers/soul_admin.py) and
   the header badge with the vault state. Each other view is its own class (soul_vault.js, soul_connectors.js,
   soul_workflows.js, soul_runs.js). */

class SoulPage {
  static VIEWS = ["overview", "connections", "workflows", "triggers", "runs", "approvals", "mcp", "gateway", "audit", "connect"];

  constructor() {
    this.views = {
      overview: new SoulOverview(this),
      connections: new SoulConnectorCards("soul-connection-list", false),
      workflows: new SoulWorkflows(this),
      triggers: new SoulTriggers(),
      gateway: new SoulGateway(),
      runs: new SoulRuns(),
      approvals: new SoulApprovals(this),
      mcp: new SoulMcpServers(),
      audit: new SoulAudit(),
      connect: { load: () => this.loadLink() },
    };
    this.helper = new SoulHelperBox(this); // one box, shown on Workflows and Triggers (soul_helper.js)
    document.querySelectorAll(".soul-nav-btn").forEach((b) => b.addEventListener("click", () => this.show(b.dataset.view)));
    const select = document.getElementById("soul-nav-select");
    document.querySelectorAll(".soul-nav-btn").forEach((b) => select.appendChild(new Option(b.textContent.trim(), b.dataset.view)));
    select.addEventListener("change", () => this.show(select.value));
    document.getElementById("soul-link-save").addEventListener("click", () => this.saveLink());
    document.getElementById("soul-map-btn")?.addEventListener("click", () => SoulMap.open());
  }

  get isAdmin() {
    return document.getElementById("soul-root").dataset.admin === "yes"; // builders: workflow parts only
  }

  get allowed() {
    return [...document.querySelectorAll(".soul-nav-btn")].map((b) => b.dataset.view);
  }

  async start() {
    const params = new URLSearchParams(location.search);
    if (params.has("oauth") || params.has("oauth_error")) {
      history.replaceState(null, "", location.pathname + location.hash); // shown once, not again on reload
    }
    const wanted = location.hash.slice(1);
    const fallback = this.isAdmin ? "overview" : "workflows";
    const link = this.isAdmin ? await api("/api/soul/link") : { url: "set", token_set: true };
    if (link.url && link.token_set) await this.checkRunning();
    await this.show(!link.url || !link.token_set ? "connect" : this.allowed.includes(wanted) ? wanted : fallback);
    if (this.isAdmin && this.allowed.includes("approvals")) {
      SoulApi.get("approvals").then((waiting) => SoulApprovals.setCount(waiting.length)).catch(() => {}); // the menu's count
    }
    if (params.get("oauth_error")) SoulDom.error(`Signing in didn't work: ${params.get("oauth_error")}`);
    if (params.get("oauth") === "connected") SoulDom.notice("Signed in: the connection is ready.");
  }

  /* Soul is linked but may be down: then every view says so in one box, instead of failing view by view. */
  async checkRunning() {
    try {
      await SoulApi.get("health");
      this.offline = false;
    } catch (_) {
      this.offline = true;
    }
  }

  showOffline(name) {
    document.getElementById("soul-offline").classList.toggle("hidden", !this.offline || name === "connect");
  }

  async show(name, arg) {
    this.leave(this.current, name);
    this.current = name;
    history.replaceState(null, "", `#${name}`);
    document.getElementById("soul-nav-select").value = name;
    document.querySelectorAll(".soul-nav-btn").forEach((b) => {
      const active = b.dataset.view === name;
      b.classList.toggle("bg-slate-800", active);
      b.classList.toggle("text-slate-100", active);
      b.classList.toggle("text-slate-300", !active);
    });
    if (!this.allowed.includes(name)) return;
    this.showOffline(name);
    const hidden = this.offline && name !== "connect"; // Connect stays usable: it's where the address is fixed
    for (const view of SoulPage.VIEWS) document.getElementById(`soul-view-${view}`).classList.toggle("hidden", hidden || view !== name);
    if (hidden) return;
    if (name === "workflows" || name === "triggers") this.helper.mount(document.getElementById(`soul-${name.slice(0, -1)}-helper`));
    SoulDom.error("");
    try {
      await this.views[name].load(arg);
    } catch (error) {
      if (error.status === 502 && name !== "connect") { // stopped while the page was open
        this.offline = true;
        this.show(name);
        return;
      }
      SoulDom.error(error.status === 409 ? error.message : `Soul: ${error.message}`);
    }
  }

  /* Coming back to a page starts fresh: an open workflow editor closes when Workflows is left (Save and run goes to
     Runs), and the AI helper's text and answer are cleared once you go beyond Workflows and Triggers, which share it
     (its "open the trigger" goes from one to the other with its answer). Saving while staying keeps everything. */
  leave(from, to) {
    if (!from || from === to) return;
    if (from === "workflows") this.views.workflows.close();
    if (!["workflows", "triggers"].includes(to)) this.helper.reset();
  }

  setBadge(state) {
    const badge = document.getElementById("soul-badge");
    const styles = { unsealed: "text-emerald-400 border-emerald-500/40", sealed: "text-warning-400 border-warning-500/40" };
    badge.textContent = state === "unsealed" ? "vault open" : state === "sealed" ? "vault sealed" : "vault not set up";
    badge.className = `rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${styles[state] || "text-slate-400 border-slate-600"}`;
  }

  async loadLink() {
    const link = await api("/api/soul/link");
    document.getElementById("soul-url").value = link.url;
    const token = document.getElementById("soul-token");
    token.value = "";
    token.placeholder = link.token_set ? "Saved (leave empty to keep it)" : "";
  }

  async saveLink() {
    const status = document.getElementById("soul-link-status");
    const token = document.getElementById("soul-token").value.trim();
    try {
      await api("/api/soul/link", {
        method: "PUT",
        body: JSON.stringify({ url: document.getElementById("soul-url").value.trim(), token: token || null }),
      });
      const health = await SoulApi.get("health");
      await SoulApi.get("vault"); // needs the token: proves it works
      status.textContent = `Connected: Soul v${health.version}, vault ${health.vault}.`;
      status.className = "text-xs text-emerald-400";
      this.setBadge(health.vault);
      this.offline = false; // it answers now: the other views open again
    } catch (error) {
      status.textContent = error.message;
      status.className = "text-xs text-red-400";
    }
  }
}

new SoulPage().start();
