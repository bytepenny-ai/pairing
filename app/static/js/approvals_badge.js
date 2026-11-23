/* "N approvals waiting" in the chat page's header and on the sidebar's Automations link: what AI agents in this
   user's runs ask them to confirm (Soul, through /api/soul/me/approvals). Checked every minute; hidden at 0, and
   when Soul isn't linked or doesn't answer (the elements exist only when Soul is linked). */

class ApprovalsBadge {
  static EVERY_MS = 60000;

  constructor() {
    this.chip = document.getElementById("approvals-badge");
    this.count = document.getElementById("automations-approval-count");
  }

  start() {
    if (!this.chip && !this.count) return;
    this.refresh();
    setInterval(() => { if (!document.hidden) this.refresh(); }, ApprovalsBadge.EVERY_MS);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) this.refresh(); });
  }

  async refresh() {
    let waiting = 0;
    try {
      const response = await fetch("/api/soul/me/approvals", { headers: { Accept: "application/json" } });
      if (response.ok) waiting = (await response.json()).length;
    } catch {
      waiting = 0; // Soul down: no badge rather than an error on the chat page
    }
    const text = `${waiting} approval${waiting === 1 ? "" : "s"} waiting`;
    if (this.chip) {
      this.chip.textContent = text;
      this.chip.classList.toggle("hidden", !waiting);
    }
    if (this.count) {
      this.count.textContent = String(waiting);
      this.count.title = text;
      this.count.classList.toggle("hidden", !waiting);
    }
  }
}

new ApprovalsBadge().start();
