/* Soul > Overview > map icon: an infographic of how Soul is built, drawn as SVG with the theme's colors (Tailwind
   classes), so it follows light and dark. Static: it explains the parts, it doesn't read live state. */

class SoulMap {
  static W = 1200;
  static H = 880;

  static open() {
    const overlay = SoulDom.el("div", "fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3");
    const panel = SoulDom.el("div", "w-full max-w-6xl max-h-[95vh] overflow-auto rounded-xl border border-slate-700 bg-slate-950 p-4 space-y-3");
    const head = SoulDom.el("div", "flex items-center justify-between gap-3");
    head.append(SoulDom.el("h2", "text-base font-semibold text-slate-100", "How Soul is built"),
      SoulDom.button("Close", () => overlay.remove()));
    panel.append(head, SoulDom.el("p", "text-xs text-slate-400",
      "Soul is its own server with its own database. pAIring is its face: people, roles and pages live there, and it talks to Soul over HTTP with Soul's token."));
    const holder = SoulDom.el("div", "w-full");
    holder.innerHTML = SoulMap.svg(); // built from fixed strings only (no data from Soul or users)
    panel.appendChild(holder);
    overlay.appendChild(panel);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) overlay.remove(); });
    document.addEventListener("keydown", function close(event) {
      if (event.key === "Escape") { overlay.remove(); document.removeEventListener("keydown", close); }
    });
    document.body.appendChild(overlay);
  }

  static box(x, y, w, h, color, title, lines, sub = "") {
    const items = lines.map((line, i) =>
      `<text x="${x + 16}" y="${y + 52 + i * 21}" class="fill-slate-300" font-size="13">• ${line}</text>`).join("");
    return `<g>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" class="fill-${color}-500/10 stroke-${color}-500/60" stroke-width="1.5"/>
      <text x="${x + 16}" y="${y + 26}" class="fill-${color}-400" font-size="15" font-weight="700">${title}</text>
      ${sub ? `<text x="${x + w - 14}" y="${y + 26}" text-anchor="end" class="fill-slate-500" font-size="11">${sub}</text>` : ""}
      ${items}
    </g>`;
  }

  /* An arrow along points [[x, y], …], with a label by its middle. */
  static path(points, label = "", dx = 8) {
    const d = points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
    const [lx, ly] = points[Math.floor((points.length - 1) / 2)];
    const [nx, ny] = points[Math.floor((points.length - 1) / 2) + 1];
    const text = label ? `<text x="${(lx + nx) / 2 + dx}" y="${(ly + ny) / 2 + 4}" text-anchor="${dx >= 0 ? "start" : "end"}" class="fill-slate-400" font-size="11">${label}</text>` : "";
    return `<path d="${d}" fill="none" class="stroke-slate-500" stroke-width="1.6" marker-end="url(#soul-arrow)"/>${text}`;
  }

  /* A free-standing arrow label, for paths whose middle runs through a narrow gap. */
  static label(x, y, text) {
    return `<text x="${x}" y="${y}" class="fill-slate-400" font-size="11">${text}</text>`;
  }

  static svg() {
    const b = SoulMap.box, p = SoulMap.path, l = SoulMap.label;
    return `<svg viewBox="0 0 ${SoulMap.W} ${SoulMap.H}" class="w-full h-auto" font-family="ui-sans-serif, system-ui, sans-serif" role="img" aria-label="How Soul is built">
      <defs><marker id="soul-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0 0L10 5L0 10z" class="fill-slate-500"/></marker></defs>

      ${b(20, 16, 360, 108, "slate", "People", ["Admins and builders: the Soul page", "Users: Automations, and chats", "Approve what agents want to change"])}
      ${b(420, 16, 360, 108, "slate", "Apps and services", ["Call /v1/chat/completions", "Each with its gateway key", "Budget, routes and rate per key"])}
      ${b(820, 16, 360, 108, "slate", "Outside events", ["Schedules (cron, in a time zone)", "Webhooks from other services", "Polls for new items"])}

      ${p([[200, 124], [200, 154]])}
      ${b(20, 156, 360, 128, "brand", "pAIring: Soul's face", ["Users, roles and groups", "Soul page and Automations page", "Chat tools for each user", "Matricxon sync · unseal all · AI keys"])}

      <rect x="20" y="300" width="1160" height="388" rx="16" class="fill-slate-900 stroke-brand-500" stroke-width="2"/>
      <text x="230" y="328" class="fill-brand-400" font-size="18" font-weight="800">Soul</text>
      <text x="282" y="328" class="fill-slate-400" font-size="13">agents, AI gateway, integrations · own server, own database</text>

      ${p([[200, 284], [200, 338]], "HTTP + Soul's token", -8)}
      ${p([[600, 124], [765, 338]], "gateway key")}
      ${p([[1000, 124], [1040, 338]], "start runs")}

      ${b(40, 340, 250, 128, "brand", "Engine", ["Queue → workers, every node", "Every step journaled", "Resume, or replay a step"])}
      ${b(310, 340, 300, 128, "sky", "Steps", ["Connector steps (20 services)", "agent.run: a model with tools", "Writes wait for approval"])}
      ${b(630, 340, 270, 128, "amber", "AI gateway", ["Routes: a name per model", "Health, load, sticky agents", "Usage and cost per route"])}
      ${b(920, 340, 240, 128, "violet", "Triggers", ["Schedules", "Webhooks /hooks/…", "Polls: new items only", "→ each starts a run"])}
      ${p([[290, 404], [308, 404]])}${p([[610, 404], [628, 404]])}

      ${b(40, 488, 350, 180, "emerald", "Vault", ["Master key: passphrase or auto-unseal", "A key per tenant → every secret", "Write-only: never shown again", "Only the broker decrypts, per call", "Every decrypt in the audit log"])}
      ${b(410, 488, 370, 180, "rose", "Governance", ["Roles and groups (from pAIring)", "Publishing: who sees what", "Approvals before agents change data", "Audit log with a hash chain", "Personal connections: owner only"])}
      ${b(800, 488, 360, 180, "teal", "Nodes", ["Many nodes, one queue", "A sealed node takes no work", "Heartbeat: the node list", "Unseal all, or auto-unseal", "Same token on every node"])}

      ${p([[200, 668], [200, 748]])}
      ${p([[460, 468], [400, 478], [400, 722], [560, 722], [560, 748]])}${l(410, 714, "calls with the secret")}
      ${p([[765, 468], [790, 478], [790, 722], [980, 722], [980, 748]])}${l(800, 714, "picks a node")}

      ${b(20, 750, 360, 124, "slate", "Soul database", ["MySQL (SQLite for a first try)", "Runs, journal, queue, vault, audit", "Behind interfaces: another DB later"])}
      ${b(420, 750, 360, 124, "slate", "Outside services", ["Slack, Google, Microsoft 365", "HubSpot, Zendesk, Jira, GitHub", "QuickBooks, Xero, Stripe, Shopify…"])}
      ${b(820, 750, 360, 124, "slate", "Models", ["Matricxon nodes (your servers)", "OpenAI, Anthropic, Azure, Gemini", "OpenRouter, Groq, Mistral and more"])}
    </svg>`;
  }
}
