/* Soul > Overview: Soul's health and its vault. The vault holds every saved login, encrypted under a master key that
   only a passphrase unlocks: after each Soul restart it is sealed until an admin unseals it here. */

const SOUL_VAULT_HELP = [
  "The vault keeps every saved login (tokens, passwords, API keys) encrypted under one master key. The master key is locked by your passphrase, and only lives in memory while the vault is unsealed.",
  "Seal now: this Soul node forgets the master key at once. Saved logins stay safe in the database, but runs that need them stop until an admin unseals with the passphrase or the recovery key. Use it if you think the server may be at risk, or before maintenance.",
  "Change the passphrase: locks the same master key under a new passphrase. Saved logins and your recovery key keep working; only the old passphrase stops working. Use at least 12 characters and share it only with the admins who unseal.",
];

class SoulOverview {
  constructor(page) {
    this.page = page;
    this.healthEl = document.getElementById("soul-health");
    this.vaultEl = document.getElementById("soul-vault");
  }

  async load() {
    const health = await SoulApi.get("health");
    const runs = await SoulApi.get("runs?limit=200");
    const counts = runs.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), {});
    this.healthEl.replaceChildren(
      SoulDom.card("Soul", `v${health.version}`, "answering"),
      SoulDom.card("Vault", health.vault),
      SoulDom.card("Recent runs", String(runs.length), "the last 200"),
      SoulDom.card("Failed / waiting", `${counts.failed || 0} / ${counts.waiting || 0}`),
    );
    this.page.setBadge(health.vault);
    this.renderVault(health.vault);
    new SoulNodes().render();
    new SoulAutoUnseal().render(health.vault).catch(() => {});
  }

  renderVault(state) {
    const head = SoulDom.el("div", "flex items-center gap-1");
    head.append(SoulDom.el("h3", "text-sm font-semibold text-slate-200", "Vault"),
      SoulConnectorHelp.link({ title: "Vault", heading: "Sealing and the passphrase", tip: "What sealing and the passphrase do", help: SOUL_VAULT_HELP, paragraphs: true, small: true }));
    const parts = [head];
    if (state === "uninitialized") {
      parts.push(SoulDom.el("p", "text-xs text-slate-400",
        "Set a passphrase to create the vault. You'll get a recovery key once: print it and keep it offline. " +
        "Without the passphrase or the recovery key, saved logins can't be recovered by anyone."));
      const pass = SoulDom.input("Passphrase (at least 12 characters)", { type: "password" });
      const again = SoulDom.input("Passphrase again", { type: "password" });
      parts.push(pass.wrap, again.wrap, SoulDom.button("Create the vault", async () => {
        if (pass.field.value !== again.field.value) throw new Error("The two passphrases differ.");
        const result = await SoulApi.post("vault/initialize", { passphrase: pass.field.value });
        this.showRecovery(result.recovery_key, result.note);
      }, "primary"));
    } else if (state === "sealed") {
      parts.push(SoulDom.el("p", "text-xs text-warning-400",
        "Sealed: this Soul takes no work until it's unsealed. Enter the passphrase (or the recovery key); every sealed node is unsealed at once."));
      const pass = SoulDom.input("Passphrase", { type: "password" });
      const recovery = SoulDom.input("…or the recovery key", { placeholder: "XXXX-XXXX-…" });
      parts.push(pass.wrap, recovery.wrap, SoulDom.button("Unseal", async () => {
        const done = await SoulNodes.unsealAll({ passphrase: pass.field.value || null, recovery_key: recovery.field.value || null });
        await this.load();
        SoulDom.notice(done);
      }, "primary"));
    } else {
      parts.push(SoulDom.el("p", "text-xs text-emerald-400", "Unsealed: saved logins can be used."));
      const fresh = SoulDom.input("New passphrase", { type: "password" });
      const row = SoulDom.el("div", "flex flex-wrap gap-2");
      row.append(
        SoulDom.button("Change the passphrase", async () => {
          await SoulApi.post("vault/passphrase", { new_passphrase: fresh.field.value });
          fresh.field.value = "";
          SoulDom.error("");
        }),
        SoulDom.button("Seal now", async () => { await SoulApi.post("vault/seal"); await this.load(); }, "danger"),
      );
      parts.push(fresh.wrap, row);
    }
    this.vaultEl.replaceChildren(...parts);
  }

  showRecovery(key, note) {
    const box = SoulDom.el("div", "space-y-3");
    box.append(
      SoulDom.el("h3", "text-sm font-semibold text-slate-200", "Your recovery key"),
      SoulDom.el("p", "rounded-md bg-slate-950 border border-warning-500/50 px-3 py-2 font-mono text-sm text-slate-100 break-all select-all", key),
      SoulDom.el("p", "text-xs text-warning-400", note),
      SoulDom.button("I've saved it", () => this.load(), "primary"),
    );
    this.vaultEl.replaceChildren(box);
    this.page.setBadge("unsealed");
  }
}
