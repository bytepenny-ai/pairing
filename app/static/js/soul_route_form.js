/* Soul > AI gateway > Routes: add a route, or (route given) edit one, in the same simple form. Pick a provider key,
   then the model from that provider's own list, then the name workflows and apps will write; the route takes its
   address from the key. "No key" is for a server you give the address of (a local vLLM, llama.cpp…). Settings the form
   doesn't show (more nodes, budget) are kept on save; "Advanced (JSON)" edits them all. */

class SoulRouteForm {
  static count = 0;

  /* advanced(route): the JSON form for the same route (null: a new one); onCancel: close without saving (edit only). */
  constructor(box, onDone, advanced, onCancel = null) {
    this.box = box;
    this.onDone = onDone;
    this.advanced = advanced;
    this.onCancel = onCancel;
  }

  async open(presetKeyId = null, route = null) {
    const [connections, types, routes] = await Promise.all([SoulApi.get("connections"), SoulApi.get("gateway/provider-types"), SoulApi.get("gateway/routes")]);
    const kinds = Object.fromEntries(types.map((t) => [t.id, t]));
    const keys = connections.filter((c) => c.connector === "ai_provider");
    const picker = SoulDom.el("select", "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100");
    for (const key of keys) {
      const type = kinds[key.meta?.provider];
      picker.appendChild(new Option(`${key.name}${type ? " · " + type.title : ""}`, key.id));
    }
    picker.appendChild(new Option("No key: a server address", ""));
    picker.value = route ? route.connection_id || "" : presetKeyId || picker.value;
    const pick = SoulDom.el("label", "block text-xs text-slate-400", "Provider key");
    pick.appendChild(picker);
    const address = SoulDom.input("Server address", { placeholder: "http://gpu-box:8000/v1", value: route?.base_url || "" });
    const model = SoulDom.input("Model", { placeholder: "e.g. gpt-4o-mini", value: route?.model || "" });
    const hint = SoulDom.el("span", "block mt-0.5 text-[11px] text-slate-500");
    model.wrap.appendChild(hint);
    const list = new SearchSelect(model.field); // the provider's whole list on focus, narrowed as you type
    const name = SoulDom.input(route ? "Route name (it can't change: workflows and apps use it)" : "Route name (what workflows and apps write; empty: the model's name)",
      { placeholder: "e.g. fast", value: route?.name || "" });
    name.field.disabled = Boolean(route);
    const priceIn = SoulDom.input("Price in (USD per million input tokens)", { type: "number", value: String(route?.price_in ?? 0) });
    const priceOut = SoulDom.input("Price out (USD per million output tokens)", { type: "number", value: String(route?.price_out ?? 0) });
    const prices = SoulDom.el("div", "grid gap-2 sm:grid-cols-2");
    prices.append(priceIn.wrap, priceOut.wrap);
    const backups = new SoulBackupRoutes(route, routes);
    const local = SoulDom.checkbox("On our own servers (prompts stay local)", route?.keeps_data_local);
    local.wrap.title = "Runs on our own servers: prompts don't leave. Local-only keys and workflows may use it.";
    const ai = new AiSettingsFields(route?.settings, { limits: { max_tokens: { min: 1, max: 200000 }, top_k: { max: 500 } } });
    const aiNote = SoulDom.el("p", "text-[11px] text-slate-500", "Used when the app or workflow gives none. If a backup route answers, it gets these settings too, without the ones its model doesn't take.");
    const thinking = SoulDom.toggle("Thinking: let the model reason before it answers", route?.thinking);
    thinking.wrap.title = "Better on hard tasks, but slower (it can take minutes) and with more tokens. Off, answers start sooner. Some models always think; Soul then asks them to keep it short.";
    const personal = SoulDom.checkbox("Use a backup route for personal data", route?.skip_personal_data);
    personal.wrap.title = "Prompts with personal data (emails, phones, cards) go to this route's backup routes. With none, the data is hidden and the prompt is sent here.";
    const refuse = SoulDom.checkbox("Refuse if there's no backup route", route?.personal_data_no_backup === "refuse");
    refuse.wrap.title = "On: a prompt with personal data gets an error when no backup route can take it. Off: the data is hidden, as [phone] or [email], and the prompt is sent.";
    refuse.wrap.classList.add("ml-5");
    const showRefuse = () => refuse.wrap.classList.toggle("hidden", !personal.field.checked);
    personal.field.addEventListener("change", showRefuse);
    showRefuse();

    const showKey = (changed) => {
      const key = keys.find((k) => k.id === picker.value);
      const type = kinds[key?.meta?.provider];
      address.wrap.classList.toggle("hidden", Boolean(key));
      if (changed || !route) local.field.checked = !key; // a server address is usually your own; a provider key, a cloud service
      list.setOptions([]);
      ai.show(type?.settings, type?.max_temperature);
      model.wrap.firstChild.textContent = type?.kind === "azure_openai" ? "Deployment name" : "Model";
      if (!key) { hint.textContent = "Any OpenAI-compatible server: type its model's name."; return; }
      hint.textContent = "Loading the provider's models…";
      SoulApi.get(`gateway/provider-keys/${key.id}/models`).then((names) => {
        list.setOptions(names);
        hint.textContent = names.length ? `${names.length} models offered: type to search.`
          : type?.kind === "azure_openai" ? "Azure can't list deployments: type the deployment name from the Azure portal."
            : "The provider didn't list its models: type the model's name.";
      }).catch((error) => { hint.textContent = `Couldn't get the model list (${error.message}): type the model's name.`; });
    };
    picker.addEventListener("change", () => showKey(true));
    showKey(false);

    const save = async (node) => {
      const key = keys.find((k) => k.id === picker.value);
      const modelName = model.field.value.trim();
      if (!modelName) throw new Error("Choose or type a model.");
      const kept = route ? (({ id, created_at, ...rest }) => rest)(route) : {}; // eslint-disable-line no-unused-vars
      await SoulApi.post("gateway/routes", {
        ...kept,
        extra_urls: kept.extra_urls || [],
        name: route ? route.name : name.field.value.trim() || modelName,
        provider: key ? kinds[key.meta?.provider]?.kind || "openai_compatible" : route && !route.connection_id ? route.provider : "openai_compatible",
        base_url: key ? "" : address.field.value.trim(),
        model: modelName,
        connection_id: key ? key.id : null,
        price_in: Math.max(0, Number(priceIn.field.value) || 0),
        price_out: Math.max(0, Number(priceOut.field.value) || 0),
        keeps_data_local: local.field.checked,
        ...backups.values(),
        settings: ai.values(),
        thinking: thinking.field.checked,
        skip_personal_data: personal.field.checked,
        personal_data_no_backup: refuse.field.checked ? "refuse" : "hide",
      });
      await SoulDom.done(node, route ? "Route saved." : "Route added.");
      await this.onDone();
    };
    const buttons = SoulDom.el("div", "flex flex-wrap gap-2 pt-1");
    buttons.append(SoulDom.button(route ? "Save changes" : "Add route", save, "primary"),
      SoulDom.button("Advanced (JSON)", () => this.advanced(route)));
    if (this.onCancel) buttons.appendChild(SoulDom.button("Cancel", () => this.onCancel()));
    const warning = route?.name && route.connection_id && /matricxon/i.test(keys.find((k) => k.id === route.connection_id)?.name || "")
      ? [SoulDom.el("p", "text-[11px] text-warning-400", "A route made by \"Add / update Matricxon models\" is written again when Matricxon's models or nodes change.")]
      : [];
    this.box.replaceChildren(SoulDom.el("h3", "text-sm font-semibold text-slate-200", route ? `Edit route "${route.name}"` : "Add a route"),
      ...warning, pick, address.wrap, model.wrap, name.wrap, prices, local.wrap, backups.el, personal.wrap, refuse.wrap,
      SoulDom.el("p", "pt-1 text-xs font-semibold text-slate-300", "AI settings"), ai.el, aiNote, thinking.wrap, buttons);
    if (presetKeyId) this.box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}
