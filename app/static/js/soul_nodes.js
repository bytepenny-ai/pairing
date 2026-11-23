/* Soul > Overview: the Soul nodes (each reports its vault state) and the auto-unseal option. Unsealing goes to every
   sealed node at once (/api/soul/unseal-all, soul_unseal_all.py). */

class SoulNodes {
  async render() {
    const box = document.getElementById("soul-nodes");
    let nodes = [];
    try { nodes = await SoulApi.get("nodes"); } catch (_) { /* an older Soul: no node list */ }
    if (nodes.length < 2) { box.replaceChildren(); box.classList.add("hidden"); return; }
    box.classList.remove("hidden");
    box.replaceChildren(SoulDom.el("h3", "text-sm font-semibold text-slate-200", `Nodes (${nodes.length})`), ...nodes.map((n) => {
      const row = SoulDom.el("div", "flex items-center justify-between gap-3 text-xs");
      row.append(SoulDom.el("span", "font-mono text-slate-300 truncate", `${n.id} · ${n.address}`),
        n.online ? SoulDom.statusChip(n.vault_state === "unsealed" ? "succeeded" : "waiting") : SoulDom.statusChip("failed"));
      row.lastChild.textContent = n.online ? n.vault_state : "offline";
      return row;
    }));
    if (nodes.some((n) => n.online && n.vault_state === "sealed")) {
      const pass = SoulDom.input("Some nodes are sealed (restarted): passphrase", { type: "password" });
      box.append(pass.wrap, SoulDom.button("Unseal sealed nodes", async () => {
        SoulDom.notice(await SoulNodes.unsealAll({ passphrase: pass.field.value || null }));
        await this.render();
      }, "primary"));
    }
  }

  /* Unseals every sealed node; returns a line per node. */
  static async unsealAll(body) {
    const results = await api("/api/soul/unseal-all", { method: "POST", body: JSON.stringify(body) });
    const failed = results.filter((r) => !r.ok);
    if (failed.length === results.length) throw new Error(failed.map((r) => r.detail).join("; "));
    return results.map((r) => `${r.node}: ${r.detail}`).join(" · ");
  }
}

class SoulAutoUnseal {
  async render(state) {
    const box = document.getElementById("soul-auto-unseal");
    if (state === "uninitialized") { box.classList.add("hidden"); return; } // nothing to unseal yet
    const auto = await SoulApi.get("vault/auto");
    box.classList.remove("hidden");
    if (state !== "unsealed") {
      box.replaceChildren(
        SoulDom.el("h3", "text-sm font-semibold text-slate-200", "Unseal automatically"),
        SoulDom.el("p", "text-xs text-slate-400", auto.kind
          ? `On (${auto.kind === "key_file" ? "key file" : "Vault transit"}), but this node couldn't unseal itself: see the audit log. Unseal above.`
          : "Off. Unseal the vault above, then you can turn it on here."),
      );
      return;
    }
    const parts = [
      SoulDom.el("h3", "text-sm font-semibold text-slate-200", "Unseal automatically"),
      SoulDom.el("p", "text-xs text-slate-400",
        "Off: after every restart an admin unseals (above). On: each node unseals itself when it starts. Weaker on purpose " +
        "for convenience: whoever has what auto-unseal uses can open the vault. The passphrase keeps working either way."),
    ];
    if (auto.kind) {
      const how = auto.kind === "key_file" ? `a key file on each node (${auto.key_file})` :
        `Vault transit key "${auto.config.key_name}" at ${auto.config.address}`;
      const warn = auto.kind === "key_file" && !auto.key_file_here ? " This node has no key file!" :
        auto.kind === "transit" && !auto.transit_token_here ? " This node has no SOUL_TRANSIT_TOKEN!" : "";
      parts.push(SoulDom.el("p", "text-xs text-emerald-400", `On, with ${how}.`));
      if (warn) parts.push(SoulDom.el("p", "text-xs text-warning-400", warn));
      parts.push(SoulDom.button("Turn off", async () => { await SoulApi.del("vault/auto"); await this.render(state); }, "danger"));
    } else {
      parts.push(...this.choices(auto, state));
    }
    box.replaceChildren(...parts);
  }

  choices(auto, state) {
    const select = SoulDom.el("select", "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100");
    select.append(new Option("Key file on each node (small installs)", "key_file"), new Option("OpenBao / HashiCorp Vault transit key (clusters)", "transit"));
    const pick = SoulDom.el("label", "block text-xs text-slate-400", "How");
    pick.appendChild(select);
    const address = SoulDom.input("Vault address", { placeholder: "https://vault.example:8200" });
    const keyName = SoulDom.input("Transit key name", { value: "soul" });
    const mount = SoulDom.input("Transit mount", { value: "transit" });
    const help = SoulDom.el("p", "text-[11px] text-slate-500");
    const transit = SoulDom.el("div", "space-y-3");
    transit.append(address.wrap, keyName.wrap, mount.wrap);
    const show = () => {
      const isTransit = select.value === "transit";
      transit.classList.toggle("hidden", !isTransit);
      help.textContent = isTransit
        ? `Each node needs SOUL_TRANSIT_TOKEN in its environment (a Vault token allowed to encrypt and decrypt with this key); it's never stored in Soul.${auto.transit_token_here ? "" : " This node doesn't have it yet."}`
        : `Soul makes ${auto.key_file} on this node; copy that file to every other node (same path, readable by Soul only). It keeps a stolen database copy useless, but not someone with the node's files too.`;
    };
    select.addEventListener("change", show);
    show();
    const turnOn = SoulDom.button("Turn on", async () => {
      await SoulApi.put("vault/auto", { kind: select.value, address: address.field.value.trim(), key_name: keyName.field.value.trim(), mount: mount.field.value.trim() });
      await this.render(state);
    }, "primary");
    return [pick, transit, help, turnOn];
  }
}
