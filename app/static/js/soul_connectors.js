/* Connectors: one card per service Soul can work with (Slack, Google, Zendesk…), with the accounts connected to it.
   A connector is the service; a connection is one saved account of it. Used by Soul > Connectors (admins: every
   service, the company's accounts) and Automations > My connectors (each user: their own accounts). SoulApi.base
   decides which. */

class SoulConnectorCards {
  /* listId: where the cards go; onlyWithLogin: hide services that need no account (the Automations page). */
  constructor(listId, onlyWithLogin) {
    this.listEl = document.getElementById(listId);
    this.onlyWithLogin = onlyWithLogin;
    this.filter = "";
    this.state = ""; // "", connected, unconnected, attention
    this.login = ""; // "", none, key, oauth
  }

  /* Cards per row: "grid" (3, fewer on narrow screens) or "list" (1); remembered in this browser. */
  static layout(set) {
    try {
      if (set) localStorage.setItem("soul-connector-layout", set);
      return localStorage.getItem("soul-connector-layout") === "list" ? "list" : "grid";
    } catch {
      return set || "grid";
    }
  }

  /* Grid: one size for plain cards (the description is kept to two lines); a card that lists accounts or has a
     form open grows, and the other cards in its row grow with it. */
  static gridClass(layout) {
    return layout === "list" ? "grid grid-cols-1 gap-3"
      : "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 [&>div]:min-h-[6.5rem] [&_.soul-card-text]:line-clamp-2";
  }

  /* A card's form button opens its form, and closes it when that same form is already open. */
  static toggle(box, key, open) {
    if (box.dataset.form === key && box.childElementCount) {
      box.replaceChildren();
      delete box.dataset.form;
      return;
    }
    open();
    box.dataset.form = key;
  }

  /* Two small buttons: 3 per row, or 1 per row. */
  layoutSwitch(cards) {
    const box = SoulDom.el("div", "ml-auto flex shrink-0 overflow-hidden rounded-md border border-slate-700");
    // the same icons as the workflow list's switch (soul_workflows.js): full lines, or short lines in columns
    const choices = [["list", "1 per row", "M4 5h16M4 12h16M4 19h16"],
      ["grid", "3 per row", "M3 5h4M10 5h4M17 5h4M3 12h4M10 12h4M17 12h4M3 19h4M10 19h4M17 19h4"]];
    const paint = () => {
      const now = SoulConnectorCards.layout();
      for (const node of box.children) node.className = `px-2 py-1.5 ${node.dataset.layout === now ? "bg-slate-800 text-slate-100" : "text-slate-500 hover:text-slate-300"}`;
      cards.className = SoulConnectorCards.gridClass(now);
    };
    for (const [layout, title, path] of choices) {
      const node = SoulDom.el("button");
      node.type = "button";
      node.title = title;
      node.dataset.layout = layout;
      node.setAttribute("aria-label", title);
      node.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="${path}"/></svg>`; // fixed markup
      node.addEventListener("click", () => { SoulConnectorCards.layout(layout); paint(); });
      box.appendChild(node);
    }
    paint();
    return box;
  }

  async load() {
    const [connectors, connections] = await Promise.all([SoulApi.get("connectors"), SoulApi.get("connections")]);
    // "ai_provider" keys belong to the AI gateway page (soul_provider_keys.js), not with the services
    this.connectors = connectors.filter((c) => c.connector !== "ai_provider" && (!this.onlyWithLogin || c.auth !== "none"));
    this.accounts = {};
    for (const c of connections) (this.accounts[c.connector] ||= []).push(c);
    this.render();
  }

  render() {
    const search = SoulDom.input("", { placeholder: "Find a service…", value: this.filter });
    search.wrap.classList.add("min-w-0", "flex-1");
    search.field.addEventListener("input", () => {
      this.filter = search.field.value;
      this.renderCards(cards);
    });
    const css = "rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100";
    const state = SoulDom.el("select", css);
    state.append(new Option("Every service", ""), new Option("Connected", "connected"),
      new Option("Not connected yet", "unconnected"), new Option("Needs attention", "attention"));
    state.value = this.state;
    state.title = "Needs attention: an account whose sign-in stopped working, or whose last Test found something it may not do";
    const login = SoulDom.el("select", css);
    login.append(new Option("Any login", ""), ...(this.onlyWithLogin ? [] : [new Option("No account needed", "none")]),
      new Option("Key or password", "key"), new Option("Sign in (OAuth)", "oauth"));
    login.value = this.login;
    state.addEventListener("change", () => { this.state = state.value; this.renderCards(cards); });
    login.addEventListener("change", () => { this.login = login.value; this.renderCards(cards); });
    this.count = SoulDom.el("p", "text-[11px] text-slate-500");
    const bar = SoulDom.el("div", "flex flex-wrap items-end gap-2");
    const cards = SoulDom.el("div", SoulConnectorCards.gridClass(SoulConnectorCards.layout()));
    bar.append(search.wrap, state, login, this.layoutSwitch(cards));
    this.listEl.replaceChildren(bar, this.count, cards);
    this.renderCards(cards);
  }

  /* The status and login filters (the text search is in renderCards). */
  matches(connector) {
    const accounts = this.accounts[connector.connector] || [];
    const troubled = accounts.some((a) => a.status !== "active"
      || (a.meta?.access?.results || []).some((r) => r.status === "no"));
    const states = { connected: accounts.length > 0, unconnected: !accounts.length && connector.auth !== "none", attention: troubled };
    const logins = { none: connector.auth === "none", oauth: connector.auth === "oauth2",
      key: !["none", "oauth2"].includes(connector.auth) };
    return (!this.state || states[this.state]) && (!this.login || logins[this.login]);
  }

  renderCards(box) {
    const words = this.filter.trim().toLowerCase();
    const shown = this.connectors
      .filter((c) => (!words || `${c.title} ${c.description}`.toLowerCase().includes(words)) && this.matches(c))
      .sort((a, b) => (this.accounts[b.connector] ? 1 : 0) - (this.accounts[a.connector] ? 1 : 0) || a.title.localeCompare(b.title));
    box.replaceChildren(...(shown.length ? shown.map((c) => this.card(c)) : [SoulDom.el("p", "text-xs text-slate-500", "No service matches.")]));
    if (this.count) this.count.textContent = `${shown.length} of ${this.connectors.length} services`;
  }

  card(connector) {
    const card = SoulDom.el("div", "flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-900 px-4 py-3");
    const head = SoulDom.el("div", "flex items-start justify-between gap-3"); // title, and the help icon in the corner
    const text = SoulDom.el("div", "min-w-0");
    const kinds = { none: "no account needed", oauth2: "sign in", bearer: "token", api_key: "API key", basic: "user and password", session: "API key", aws: "access key" };
    text.append(SoulDom.el("p", "text-sm font-medium text-slate-100", connector.title),
      SoulDom.el("p", "soul-card-text text-[11px] text-slate-500", `${connector.description} · ${kinds[connector.auth] || connector.auth}`));
    text.lastChild.title = text.lastChild.textContent; // the whole description when it's cut short
    head.appendChild(text);
    if (connector.help?.length) head.appendChild(SoulConnectorHelp.link(connector));
    const formBox = SoulDom.el("div", "empty:hidden"); // no gap while no form is open
    card.append(head);
    for (const account of this.accounts[connector.connector] || []) card.appendChild(this.accountRow(account, connector, formBox));
    card.appendChild(formBox);
    if (connector.auth !== "none") { // at the bottom left of every card (mt-auto); testing is in the forms
      const actions = SoulDom.el("div", "mt-auto flex items-center gap-2 pt-1");
      actions.appendChild(SoulDom.button("Connect an account", () => SoulConnectorCards.toggle(formBox, "connect", () => this.connectForm(connector, formBox))));
      card.appendChild(actions);
    }
    return card;
  }

  accountRow(account, connector, formBox) {
    // the buttons sit at the bottom right however many lines the account shows (id, access badges)
    const row = SoulDom.el("div", "flex items-end justify-between gap-3 rounded-md bg-slate-950 border border-slate-800 px-3 py-2");
    const name = SoulDom.el("p", "flex items-center gap-2 text-xs text-slate-200 min-w-0");
    name.append(SoulDom.el("span", "truncate", account.name));
    if (account.status !== "active") name.appendChild(SoulDom.statusChip(account.status === "pending" ? "waiting" : "failed"));
    const hint = { pending: "sign-in not finished", reconnect: "signing in stopped working: delete it and connect again" };
    const left = SoulDom.el("div", "min-w-0");
    left.append(name, SoulDom.el("p", "text-[10px] text-slate-500 font-mono truncate", hint[account.status] || `id ${account.id}`));
    const access = SoulAccess.saved(account.meta); // what it could reach at its last Test
    if (access) left.appendChild(access);
    const buttons = SoulDom.el("div", "flex shrink-0 self-end gap-2");
    buttons.append(
      SoulDom.button("Edit", () => SoulConnectorCards.toggle(formBox, `edit:${account.id}`,
        () => SoulConnectionEditor.open(formBox, account, connector, () => this.load()))),
      SoulDom.button("Delete", async () => {
        if (!confirm(`Delete "${account.name}"? Workflows that use it will stop working.`)) return;
        await SoulApi.del(`connections/${account.id}`);
        await this.load();
      }, "danger"),
    );
    row.append(left, buttons);
    return row;
  }

  /* Type the login, Test it if you like, then Save. OAuth ones are tested from their Edit form once signed in. */
  connectForm(connector, box) {
    const name = SoulDom.input("Name it", { placeholder: `e.g. ${connector.title} - support team` });
    const fields = {};
    const inputs = (connector.secret_fields || []).map((field) => {
      const input = SoulDom.input(field, { type: (connector.plain_fields || []).includes(field) ? "text" : "password" });
      const options = connector.choices?.[field];
      if (options) { // one of a few values, like sandbox or production
        const select = SoulDom.el("select", input.field.className);
        for (const value of options) select.appendChild(new Option(value, value));
        input.field.replaceWith(select);
        input.field = select;
      }
      fields[field] = input.field;
      return input.wrap;
    });
    const callback = `${location.origin}/soul/oauth/callback`;
    const note = connector.auth === "oauth2"
      ? (fields.client_id ? `You'll sign in at ${connector.title}. Register an app there with this redirect URI, then give its client id and secret: ${callback}`
        : `You'll sign in at ${connector.title}.`)
      : "Test checks the login before saving. Saved encrypted in Soul's vault, and never shown again.";
    const typed = () => Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.value]));
    const result = SoulConnectionTest.line();
    const buttons = SoulDom.el("div", "flex flex-wrap gap-2 pt-1");
    buttons.append(
      SoulDom.button(connector.auth === "oauth2" ? "Continue to sign in" : "Save", async (node) => {
        const values = typed();
        const label = name.field.value.trim() || connector.title;
        if (connector.auth === "oauth2") {
          const { client_id, client_secret, ...extra } = values;
          const started = await SoulApi.post("connections/oauth/start", {
            connector: connector.connector, name: label, redirect_uri: callback, client_id, client_secret, extra,
          });
          window.location.href = started.authorize_url; // the service sends the browser back to /soul/oauth/callback
          return;
        }
        await SoulApi.post("connections", { connector: connector.connector, name: label, secret: values });
        await SoulDom.done(node, `${label} connected.`);
        await this.load();
      }, "primary"),
      ...(connector.auth === "oauth2" ? [] : [SoulConnectionTest.button(
        () => SoulApi.post(`connectors/${connector.connector}/test`, { secret: typed() }), result)]),
      SoulDom.button("Cancel", () => box.replaceChildren()),
    );
    box.replaceChildren(SoulDom.el("div", "space-y-3 rounded-md border border-slate-700 px-3 py-3"));
    box.firstChild.append(SoulDom.el("p", "text-xs font-semibold text-slate-200", `Connect ${connector.title}`),
      SoulDom.el("p", "text-[11px] text-slate-500", note), name.wrap, ...inputs, buttons, result);
    (inputs.length ? box.querySelector("input[type=password], input") : name.field)?.focus();
  }
}
