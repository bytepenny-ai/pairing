/* Soul > AI gateway: model routes (a name apps use, and the provider behind it), gateway keys (shown once) and this
   month's usage. Provider API keys are ordinary connections of the "AI provider key" type. */

const SOUL_ROUTE_EXAMPLE = {
  name: "fast", provider: "openai_compatible", base_url: "http://127.0.0.1:8080/v1", model: "qwen3-8b",
  extra_urls: [], connection_id: null, fallbacks: [], price_in: 0, price_out: 0, redact_pii: false, thinking: false,
  settings: {}, // temperature, top_p, max_tokens...; missing: the model's default
};

class SoulGateway {
  /* Matricxon's models as routes, by pAIring (soul_matricxon_sync.py). Opening the page asks no node unless pAIring's
     node list or key changed; it shows the last sync. The button asks every node (new models). */
  async matricxonCard() {
    const box = document.getElementById("soul-matricxon-sync");
    const result = SoulDom.el("p", "text-xs text-slate-400");
    const run = async (onlyIfChanged) => {
      const done = await api("/api/soul/matricxon-sync", { method: "POST", body: JSON.stringify({ only_if_changed: onlyIfChanged }) });
      if (!done.synced_at) return false; // never synced yet
      const tools = done.with_tools.length ? ` ${done.with_tools.length} of them can use tools (what agents need).` : " None of them can use tools, so agents can't use them yet.";
      const names = done.models.map((m) => done.short_names[m] || m);
      const down = done.unreachable?.length ? ` Not answering now: ${done.unreachable.join(", ")} (tried last until it's back).` : "";
      result.textContent = `Last checked ${SoulDom.time(done.synced_at)}: ${done.models.length} model(s) on ${done.nodes} node(s); in workflows write: ${names.join(", ") || "none"}.${tools}${down}` +
        (done.removed.length ? ` Removed: ${done.removed.join(", ")}.` : "") + (done.key ? " Matricxon's API key is in the vault." : "");
      return done.changed;
    };
    box.replaceChildren(
      SoulDom.el("h3", "text-sm font-semibold text-slate-200", "Matricxon models"),
      SoulDom.el("p", "text-xs text-slate-500",
        "pAIring adds a route for each Matricxon chat model, named after the model, spread over your nodes with the others as fallbacks. " +
        "An agent step then just names the model."),
      SoulDom.button("Add / update Matricxon models", async () => {
        box.querySelector("#soul-side-error")?.remove();
        try { await run(false); await this.load(false); } catch (error) { SoulDom.panelError(box, error.message); } // in the card
      }, "primary"),
      result,
    );
    try {
      if (await run(true)) await this.load(false);
    } catch (error) {
      SoulDom.panelError(box, error.message);
    }
  }

  async load(withSync = true) {
    if (withSync) this.matricxonCard(); // in the background: the lists below don't wait for Matricxon
    const [routes, keys, usage, connections] = await Promise.all([
      SoulApi.get("gateway/routes"), SoulApi.get("gateway/keys"), SoulApi.get("gateway/usage?days=30"), SoulApi.get("connections"),
    ]);
    this.keyNames = Object.fromEntries(connections.map((c) => [c.id, c.name]));
    const requests = usage.routes.reduce((n, r) => n + r.requests, 0);
    const failures = usage.routes.reduce((n, r) => n + r.failures, 0);
    const tokens = usage.routes.reduce((n, r) => n + r.input_tokens + r.output_tokens, 0);
    document.getElementById("soul-gateway-usage").replaceChildren(
      SoulDom.card("Requests", requests.toLocaleString(), "last 30 days"),
      SoulDom.card("Failed", failures.toLocaleString(), "fallbacks included"),
      SoulDom.card("Tokens", tokens.toLocaleString()),
      SoulDom.card("Cost", "$" + usage.total_usd.toFixed(2), "by the routes' prices"),
    );
    this.list("soul-route-list", routes, (r) => [r.name, this.routeText(r)],
      (r) => SoulApi.del(`gateway/routes/${encodeURIComponent(r.name)}`), "No routes yet.", (r) => this.editRoute(r), (r) => [SoulRouteName.copy(r)]);
    this.list("soul-key-list", keys, (k) => [k.name, this.keyText(k)],
      (k) => SoulApi.del(`gateway/keys/${k.id}`), "No keys yet.", (k) => this.keyForm(routes, k),
      (k) => [SoulDom.button("New value", async () => {
        if (!confirm(`Give "${k.name}" a new value? The current one stops working at once: apps using it need the new one.`)) return;
        const renewed = await SoulApi.post(`gateway/keys/${k.id}/new-value`);
        await this.load(false);
        this.showSecret(renewed, `New value for "${k.name}"`);
      })]);
    // nothing open on arrival: each "new" form opens in the side panel from its button
    document.getElementById("soul-route-form").replaceChildren(SoulDom.button("Add a route", () => this.routeForm(), "primary"));
    document.getElementById("soul-key-form").replaceChildren(SoulDom.button("Generate a key", () => this.keyForm(routes), "primary"));
    new SoulBudgets(document.getElementById("soul-budgets"), routes).render().catch((error) => SoulDom.error(error.message));
    new SoulProviderKeys(() => this.load(false), (keyId) => this.routeForm(keyId)).render();
  }

  routeText(route) {
    const more = (route.extra_urls || []).length;
    const where = route.base_url || "the key's address";
    const parts = [`→ ${route.model}`, more ? `${where} +${more} more node${more === 1 ? "" : "s"}` : where];
    if (route.connection_id) parts.push(`key: ${this.keyNames?.[route.connection_id] || "missing!"}`);
    if (route.fallbacks.length) parts.push("then " + route.fallbacks.join(", "));
    if (route.redact_pii) parts.push("masks personal data");
    if (route.monthly_budget_usd) parts.push(`budget $${route.monthly_budget_usd}/month`);
    if (AiSettingsFields.text(route.settings)) parts.push(AiSettingsFields.text(route.settings));
    if (route.thinking) parts.push("thinks first");
    if (route.keeps_data_local) parts.push("keeps data local");
    if (route.skip_personal_data) parts.push("personal data goes to a backup route");
    return parts.join(" · ");
  }

  keyText(key) {
    const parts = [key.enabled ? "" : "OFF", key.routes.length ? key.routes.join(", ") : "all routes"].filter(Boolean);
    let spent = "$" + key.spent_this_month_usd.toFixed(2) + " this month";
    if (key.monthly_budget_usd) spent += " of $" + key.monthly_budget_usd;
    parts.push(spent);
    if (key.requests_per_minute) parts.push(key.requests_per_minute + "/min");
    if (key.local_only) parts.push("local models only");
    return parts.join(" · ");
  }

  /* more: extra buttons for an item's row (e.g. a key's New value). */
  list(id, items, describe, drop, empty, edit = null, more = null) {
    document.getElementById(id).replaceChildren(...(items.length ? items.map((item) => {
      const [title, detail] = describe(item);
      const row = SoulDom.el("div", "flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900 px-4 py-2.5");
      const text = SoulDom.el("div", "min-w-0");
      text.append(SoulDom.el("p", "text-sm text-slate-200 truncate", title), SoulDom.el("p", "text-[11px] text-slate-500 truncate", detail));
      const buttons = SoulDom.el("div", "flex shrink-0 gap-2");
      if (more) buttons.append(...more(item));
      if (edit) buttons.appendChild(SoulDom.button("Edit", () => edit(item)));
      buttons.appendChild(SoulDom.button("Delete", async () => {
        if (!confirm(`Delete ${title}?`)) return;
        await drop(item);
        await this.load();
      }, "danger"));
      row.append(text, buttons);
      return row;
    }) : [SoulDom.el("p", "text-xs text-slate-500", empty)]));
  }

  /* Adding a route: the simple form (soul_route_form.js), optionally with a provider key already chosen. */
  routeForm(presetKeyId = null) {
    const body = SoulDom.el("div", "space-y-3");
    SoulSidePanel.open("34rem", "Add a route", [body]);
    const saved = async () => { SoulSidePanel.close(); await this.load(false); };
    return new SoulRouteForm(body, saved, () => this.jsonRouteForm(null, body), () => SoulSidePanel.close()).open(presetKeyId);
  }

  /* Editing a route: the same simple form in the side panel, so "Add a route" stays where it is. */
  editRoute(route, json = false) {
    const body = SoulDom.el("div", "space-y-3");
    SoulSidePanel.open("34rem", `Route ${route.name}`, [body]);
    if (json) return this.jsonRouteForm(route, body);
    const saved = async () => { SoulSidePanel.close(); await this.load(false); };
    return new SoulRouteForm(body, saved, () => this.editRoute(route, true), () => SoulSidePanel.close()).open(null, route);
  }

  /* Every setting as JSON (fallbacks, more nodes, prices): a new route, or (route given) an existing one to edit;
     saving under the same name replaces it. */
  jsonRouteForm(route = null, box) {
    const { id, created_at, name, ...settings } = route || {};
    const shown = route ? settings : SOUL_ROUTE_EXAMPLE;
    const body = SoulDom.input(route ? `Settings of "${name}" (JSON)` : "Route (JSON)", {
      type: "textarea", value: JSON.stringify(shown, null, 2),
    });
    body.field.classList.replace("min-h-[14rem]", "min-h-[11rem]");
    const buttons = SoulDom.el("div", "flex flex-wrap gap-2 pt-1");
    buttons.appendChild(SoulDom.button(route ? "Save changes" : "Save route", async (node) => {
      let parsed;
      try { parsed = JSON.parse(body.field.value); } catch (error) { throw new Error(`Not valid JSON: ${error.message}`); }
      await SoulApi.post("gateway/routes", route ? { ...parsed, name } : parsed);
      await SoulDom.done(node, route ? "Route saved." : "Route added.");
      SoulSidePanel.close();
      await this.load(false);
    }, "primary"));
    buttons.appendChild(SoulDom.button("Back to the form", () => (route ? this.editRoute(route) : this.routeForm())));
    box.replaceChildren(
      SoulDom.el("h3", "text-sm font-semibold text-slate-200", route ? `Edit route "${name}"` : "Add a route (advanced)"),
      SoulDom.el("p", "text-[11px] text-slate-500",
        "provider: openai_compatible (llama.cpp, Matricxon, vLLM, OpenRouter, OpenAI) or anthropic. extra_urls: more " +
        "servers with the same model (a cluster's nodes); Soul picks by health and load, and keeps an agent on one. connection_id: an " +
        "\"AI provider key\" connection, or null. Prices: USD per million tokens."),
      ...(route ? [SoulDom.el("p", "text-[11px] text-warning-400",
        "A route made by \"Add / update Matricxon models\" is written again when Matricxon's models or nodes change.")] : []),
      body.wrap,
      buttons,
    );
  }

  /* A key's value, just made: shown once, under the key form, scrolled into view, with a Copy button. */
  showSecret(created, title, into = null) {
    const box = SoulDom.el("div", "space-y-2 rounded-md border border-warning-500/50 px-3 py-3");
    const head = SoulDom.el("div", "flex items-center justify-between gap-2");
    const value = SoulDom.el("p", "font-mono text-xs text-slate-100 break-all select-all", created.secret);
    const copy = SoulDom.button("Copy", async () => {
      await SoulClipboard.copy(created.secret);
      copy.textContent = "Copied";
      setTimeout(() => { copy.textContent = "Copy"; }, 2000);
    });
    copy.className = "rounded-md border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800";
    head.append(SoulDom.el("p", "text-xs font-semibold text-slate-200", title), copy);
    box.append(head, value, SoulDom.el("p", "text-[11px] text-slate-400", created.note));
    const close = SoulDom.button("Done", () => SoulSidePanel.close(), "primary");
    if (into) into.replaceChildren(box, close);
    else SoulSidePanel.open("30rem", title, [box, close], "text-slate-100");
  }

  /* A new key, or (key given) an existing one to change: its name, routes, limits and on/off. Its value never changes. */
  keyForm(available, key = null) {
    const name = SoulDom.input("Name", { placeholder: "e.g. Support app", value: key?.name || "" });
    const routesBox = SoulDom.el("label", "block text-xs text-slate-400", "Allowed routes");
    const picker = SoulDom.el("select", "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100");
    picker.multiple = true;
    picker.size = Math.min(Math.max(available.length + 1, 3), 8);
    const chosen = new Set(key?.routes || []);
    const all = new Option("All routes", "*", false, chosen.size === 0); // "*": no limit (an empty list for Soul)
    picker.appendChild(all);
    for (const route of available) {
      const target = route.model === route.name ? route.base_url : `${route.model} at ${route.base_url}`;
      picker.appendChild(new Option(`${route.name}  →  ${target}`, route.name, false, chosen.has(route.name)));
    }
    picker.addEventListener("change", () => { // "All routes" and single routes exclude each other
      const picked = [...picker.selectedOptions].map((o) => o.value);
      if (picked.includes("*") && picked.length > 1) all.selected = picker.dataset.last !== "*";
      if (all.selected) [...picker.options].forEach((o) => { if (o !== all) o.selected = false; });
      picker.dataset.last = all.selected ? "*" : "";
    });
    picker.dataset.last = all.selected ? "*" : "";
    routesBox.append(picker, SoulDom.el("span", "block mt-0.5 text-[11px] text-slate-500", "Ctrl+click (Cmd+click on a Mac) to pick several."));
    const budget = SoulDom.input("Monthly budget in USD (0 = none)", { type: "number", value: String(key?.monthly_budget_usd ?? 0) });
    const perMinute = SoulDom.input("Requests per minute (0 = no limit)", { type: "number", value: String(key?.requests_per_minute ?? 0) });
    const local = SoulDom.checkbox("Local models only: calls go only to routes on your own servers (for apps with customer data)", key?.local_only);
    const onRow = SoulDom.el("label", "flex items-center gap-2 text-xs text-slate-300");
    const enabled = SoulDom.el("input");
    enabled.type = "checkbox";
    enabled.checked = key ? key.enabled : true;
    onRow.append(enabled, document.createTextNode("On (off: every call with it is refused, until turned on again)"));
    const values = () => ({
      name: name.field.value.trim(),
      routes: all.selected ? [] : [...picker.selectedOptions].map((o) => o.value),
      monthly_budget_usd: Number(budget.field.value) || 0,
      requests_per_minute: Number(perMinute.field.value) || 0,
      local_only: local.field.checked,
    });
    const buttons = SoulDom.el("div", "flex flex-wrap gap-2 pt-1");
    if (key) { // editing: in the side panel, so "Generate a key" stays where it is
      buttons.append(
        SoulDom.button("Save changes", async (node) => {
          await SoulApi.put(`gateway/keys/${key.id}`, { ...values(), enabled: enabled.checked });
          await SoulDom.done(node, "Key saved.");
          SoulSidePanel.close();
          await this.load(false);
        }, "primary"),
        SoulDom.button("Cancel", () => SoulSidePanel.close()),
      );
      const body = SoulDom.el("div", "space-y-3");
      body.append(SoulDom.el("p", "text-[11px] text-slate-500", "The key's value stays the same here. To replace it, press New value on the key's row."),
        name.wrap, routesBox, budget.wrap, perMinute.wrap, local.wrap, onRow, buttons);
      SoulSidePanel.open("30rem", `Edit key "${key.name}"`, [body], "text-slate-100");
      return;
    } else {
      const body = SoulDom.el("div", "space-y-3");
      buttons.append(SoulDom.button("Generate key", async () => {
        const created = await SoulApi.post("gateway/keys", values());
        await this.load(false);
        this.showSecret(created, `Key "${created.key.name}"`, body); // in this panel, with Copy
      }, "primary"), SoulDom.button("Cancel", () => SoulSidePanel.close()));
      body.append(name.wrap, routesBox, budget.wrap, perMinute.wrap, local.wrap, buttons);
      SoulSidePanel.open("30rem", "Generate a key", [body], "text-slate-100");
    }
  }

}
