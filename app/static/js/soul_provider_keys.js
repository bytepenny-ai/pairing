/* Soul > AI gateway > Provider keys: the keys of AI services, by type like pAIring's connectors (OpenAI, Azure OpenAI…),
   each asking its own fields (Soul's provider_types.py). "Add a route" makes a route with a key and a model; the
   route takes its address from the key. The key the Matricxon sync made is managed by pAIring (soul_matricxon_sync.py). */

const SOUL_SYNCED_KEY = "Matricxon (from pAIring)";

class SoulProviderKeys {
  constructor(onChange, addRoute) {
    this.box = document.getElementById("soul-provider-keys");
    this.onChange = onChange;
    this.addRoute = addRoute; // opens Routes > Add a route with this key chosen
  }

  async render() {
    const [all, types, routes] = await Promise.all([
      SoulApi.get("connections"), SoulApi.get("gateway/provider-types"), SoulApi.get("gateway/routes"),
    ]);
    this.types = Object.fromEntries(types.map((t) => [t.id, t]));
    this.routesOf = {};
    for (const route of routes) if (route.connection_id) (this.routesOf[route.connection_id] ||= []).push(route);
    const keys = all.filter((c) => c.connector === "ai_provider");
    const rows = keys.map((key) => this.row(key));
    this.box.replaceChildren(
      ...(rows.length ? rows : [SoulDom.el("p", "text-xs text-slate-500", "No provider keys yet.")]),
      SoulDom.button("Add a provider key", () => this.keyForm(null), "primary"),
    );
  }

  row(key) {
    const meta = key.meta || {};
    const type = this.types[meta.provider];
    const synced = key.name === SOUL_SYNCED_KEY;
    const plain = Object.entries(meta).filter(([k]) => !["provider", "provider_title"].includes(k)).map(([, v]) => v);
    const row = SoulDom.el("div", "flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900 px-4 py-2.5");
    const text = SoulDom.el("div", "min-w-0");
    text.append(SoulDom.el("p", "text-sm text-slate-200 truncate", key.name),
      SoulDom.el("p", "text-[11px] text-slate-500 truncate", [type?.title || "API key", ...plain, `id ${key.id}`].join(" · ")));
    const used = this.routesOf[key.id] || [];
    text.appendChild(SoulDom.el("p", "text-[11px] text-slate-400", used.length
      ? `Used by ${used.length} route${used.length === 1 ? "" : "s"} (see Routes below)` : "No routes use it yet"));
    if (synced) {
      text.appendChild(SoulDom.el("p", "text-[11px] text-slate-400",
        "Managed by pAIring's Matricxon sync. To change the key: pAIring's Cluster page (cluster mode) or Inference > Engine."));
    }
    const result = SoulConnectionTest.line();
    text.appendChild(result);
    const buttons = SoulDom.el("div", "flex shrink-0 gap-2");
    buttons.appendChild(SoulConnectionTest.saved(key, result));
    if (!synced) {
      if (type) buttons.appendChild(SoulDom.button("Edit", () => this.keyForm(key)));
      buttons.appendChild(SoulDom.button("Delete", async () => {
        if (!confirm(`Delete the key "${key.name}"? Routes that use it will fail.`)) return;
        await SoulApi.del(`connections/${key.id}`);
        await this.render();
        this.onChange();
      }, "danger"));
    }
    row.append(text, buttons);
    return row;
  }

  /* A new key (pick the provider, then its fields), or an existing one, in the side panel: empty secret fields keep
     the saved values. */
  keyForm(key) {
    const box = SoulDom.el("div", "space-y-3");
    const done = () => SoulSidePanel.close();
    const picker = SoulDom.el("select", "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100");
    for (const type of Object.values(this.types)) picker.appendChild(new Option(type.title, type.id));
    if (key) { picker.value = key.meta.provider; picker.disabled = true; }
    const pick = SoulDom.el("label", "block text-xs text-slate-400", "Provider");
    pick.appendChild(picker);
    const name = SoulDom.input("Name", { value: key?.name || "", placeholder: "e.g. OpenAI - company" });
    const fieldsBox = SoulDom.el("div", "space-y-3");
    const importBox = SoulDom.el("div");
    let inputs = {};
    const showFields = () => {
      this.offerImport(picker.value, key, name, importBox);
      const type = this.types[picker.value];
      inputs = {};
      fieldsBox.replaceChildren(
        ...(type.note ? [SoulDom.el("p", "text-[11px] text-slate-500", type.note)] : []),
        ...type.fields.map((f) => {
          const value = key && !f.secret ? key.meta[f.name] || "" : f.default;
          const placeholder = key && f.secret ? "leave empty to keep the saved one" : f.placeholder;
          const input = SoulDom.input(f.label, { type: f.secret ? "password" : "text", value, placeholder });
          inputs[f.name] = input.field;
          return input.wrap;
        }),
      );
    };
    picker.addEventListener("change", showFields);
    showFields();
    const typed = () => Object.fromEntries(Object.entries(inputs).map(([k, f]) => [k, f.value]));
    const result = SoulConnectionTest.line();
    const buttons = SoulDom.el("div", "flex flex-wrap gap-2 pt-1");
    buttons.append(
      SoulDom.button(key ? "Save changes" : "Save key", async (node) => {
        const body = { provider: picker.value, name: name.field.value.trim(), fields: typed() };
        const saved = key ? await SoulApi.put(`gateway/provider-keys/${key.id}`, body) : await SoulApi.post("gateway/provider-keys", body);
        await SoulDom.done(node, key ? "Key saved." : "Key saved. Next: add a route that uses it.");
        done();
        await this.render();
        if (!key) this.addRoute(saved.id);
      }, "primary"),
      SoulConnectionTest.button(() => SoulApi.post("gateway/provider-keys/test", { // empty fields: the saved values
        provider: picker.value, fields: typed(), connection_id: key?.id || null,
      }), result),
      SoulDom.button("Cancel", done),
    );
    const usedBox = SoulDom.el("p", "text-[11px] text-slate-400");
    if (key) {
      const used = this.routesOf[key.id] || [];
      usedBox.textContent = used.length ? `Used by: ${used.map((r) => r.name).join(", ")}` : "No routes use this key yet.";
    }
    box.append(pick, importBox, name.wrap, fieldsBox, buttons, result, ...(key ? [usedBox] : []));
    SoulSidePanel.open("30rem", key ? `Edit "${key.name}"` : "Add a provider key", [box], "text-slate-100");
  }

  /* When pAIring has a key for this provider (Admin settings > Connectors), offers to use it. pAIring sends it to Soul
     itself (soul_provider_import.py), so it never reaches the browser. */
  async offerImport(provider, key, name, box) {
    box.replaceChildren();
    let state;
    try { state = await api(`/api/soul/provider-import/${provider}`); } catch (_) { return; }
    if (!state.available) return;
    const panel = SoulDom.el("div", "space-y-2 rounded-md border border-brand-500/40 px-3 py-2");
    panel.append(
      SoulDom.el("p", "text-xs text-slate-300", key
        ? `pAIring has a ${state.title} key too (Admin settings > Connectors). If it changed there, copy it here again.`
        : `pAIring already has a ${state.title} key (Admin settings > Connectors). Use it instead of typing it again?`),
      SoulDom.button(key ? "Replace with pAIring's key" : "Import it from pAIring", async (node) => {
        const saved = await api("/api/soul/provider-import", {
          method: "POST", body: JSON.stringify({ provider, name: name.field.value.trim(), connection_id: key?.id || null }),
        });
        await SoulDom.done(node, `${state.title} key ${key ? "updated" : "imported"} from pAIring.`);
        SoulSidePanel.close();
        await this.render();
        if (!key) this.addRoute(saved.id);
      }, "primary"),
    );
    box.appendChild(panel);
  }
}
