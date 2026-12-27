/* Shared pieces of the Soul page: calls to Soul through pAIring (/api/soul/call/..., routers/soul_admin.py) and small
   DOM builders. Everything from Soul goes in with textContent, never as HTML. */

class SoulApi {
  static base = "/api/soul/call/"; // admins; the Automations page uses "/api/soul/me/" (calls as the signed-in user)

  static call(method, path, body) {
    const options = { method };
    if (body !== undefined) options.body = JSON.stringify(body);
    return api(`${SoulApi.base}${path}`, options);
  }
  static get(path) { return SoulApi.call("GET", path); }
  static post(path, body) { return SoulApi.call("POST", path, body ?? {}); }
  static del(path) { return SoulApi.call("DELETE", path); }
  static put(path, body) { return SoulApi.call("PUT", path, body ?? {}); }
}

class SoulDom {
  static el(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== "") node.textContent = text;
    return node;
  }

  static button(label, onClick, kind = "plain") {
    const styles = {
      primary: "rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-500",
      plain: "rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800",
      danger: "rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-400 hover:border-red-500 hover:text-red-400",
    };
    const node = SoulDom.el("button", styles[kind], label);
    node.type = "button";
    node.addEventListener("click", async () => {
      node.disabled = true;
      document.getElementById("soul-form-error")?.remove();
      SoulDom.clicked = node; // an error while it runs is shown on its form (SoulDom.error)
      try { await onClick(node); } catch (error) { SoulDom.error(error.message); } finally {
        node.disabled = false;
        if (SoulDom.clicked === node) SoulDom.clicked = null;
      }
    });
    return node;
  }

  static input(label, { type = "text", placeholder = "", value = "" } = {}) {
    const wrap = SoulDom.el("label", "block text-xs text-slate-400", label);
    const field = SoulDom.el(type === "textarea" ? "textarea" : "input",
      "mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100" +
      (type === "textarea" ? " font-mono min-h-[14rem] resize-y" : ""));
    if (type !== "textarea") field.type = type;
    if (type === "password") field.autocomplete = "off";
    field.placeholder = placeholder;
    field.value = value;
    wrap.appendChild(field);
    return { wrap, field };
  }

  static checkbox(label, checked = false) {
    const wrap = SoulDom.el("label", "flex items-center gap-2 text-xs text-slate-300");
    const field = SoulDom.el("input");
    field.type = "checkbox";
    field.checked = Boolean(checked);
    wrap.append(field, document.createTextNode(label));
    return { wrap, field };
  }

  /* An on/off switch, with "On" or "Off" beside its label. */
  static toggle(label, checked = false) {
    const wrap = SoulDom.el("label", "flex cursor-pointer items-center gap-3 text-xs text-slate-300");
    const field = SoulDom.el("input", "peer sr-only");
    field.type = "checkbox";
    field.setAttribute("role", "switch");
    field.checked = Boolean(checked);
    const track = SoulDom.el("span", "relative h-5 w-9 shrink-0 rounded-full bg-slate-700 transition-colors peer-checked:bg-brand-600 "
      + "peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 after:absolute after:left-0.5 after:top-0.5 "
      + "after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-transform after:content-[''] peer-checked:after:translate-x-4");
    const state = SoulDom.el("span", "text-slate-500");
    const show = () => { state.textContent = field.checked ? "On" : "Off"; };
    field.addEventListener("change", show);
    show();
    wrap.append(field, track, SoulDom.el("span", "", label), state);
    return { wrap, field };
  }

  static card(label, value, hint = "") {
    const box = SoulDom.el("div", "rounded-lg bg-slate-900 border border-slate-800 px-4 py-3");
    box.append(SoulDom.el("p", "text-xs text-slate-500", label), SoulDom.el("p", "mt-1 text-sm font-semibold text-slate-100", value));
    if (hint) box.appendChild(SoulDom.el("p", "text-[11px] text-slate-500", hint));
    return box;
  }

  static json(value) {
    return SoulDom.el("pre", "max-h-64 overflow-auto rounded-md bg-slate-950 border border-slate-800 p-2 text-[11px] text-slate-300",
      JSON.stringify(value, null, 2));
  }

  static time(iso) {
    return iso ? new Date(iso).toLocaleString() : "—";
  }

  static statusChip(status) {
    const colors = {
      succeeded: "text-emerald-400 border-emerald-500/40", failed: "text-red-400 border-red-500/40",
      running: "text-brand-500 border-brand-500/40", waiting: "text-warning-400 border-warning-500/40",
    };
    return SoulDom.el("span", `rounded-full border px-2 py-0.5 text-[10px] uppercase ${colors[status] || "text-slate-400 border-slate-600"}`, status);
  }

  /* Errors and notices float at the bottom of the window, so they're seen wherever the page is scrolled. Errors stay
     until closed or the next action; notices go after a few seconds. Position is inline: Tailwind's browser build
     adds classes only after they first appear. */
  static error(message, kind = "error") {
    document.getElementById("soul-side-error")?.remove();
    const panel = document.getElementById("soul-side-panel"); // a form in the side panel: say it there
    if (panel && message && kind === "error") {
      SoulDom.panelError(panel, message);
      return;
    }
    if (message && kind === "error" && SoulDom.clicked?.isConnected) { // a form's button: say it on that form
      SoulDom.formError(SoulDom.clicked, message);
      return;
    }
    const box = document.getElementById("soul-error");
    clearTimeout(SoulDom.hideTimer);
    box.replaceChildren();
    box.classList.toggle("hidden", !message);
    if (!message) return;
    const colors = kind === "error" ? "border-warning-500/60 text-warning-400" : "border-emerald-500/50 text-emerald-400";
    box.className = `flex items-start gap-3 rounded-lg border bg-slate-900 px-3 py-2.5 text-xs shadow-xl ${colors}`;
    Object.assign(box.style, { position: "fixed", left: "50%", bottom: "1rem", transform: "translateX(-50%)", zIndex: "60",
      width: "min(36rem, calc(100vw - 2rem))" });
    const close = SoulDom.el("button", "shrink-0 rounded px-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200", "×");
    close.type = "button";
    close.title = "Close";
    close.addEventListener("click", () => SoulDom.error(""));
    box.append(SoulDom.el("span", "min-w-0 flex-1 break-words", message), close);
    if (kind !== "error") SoulDom.hideTimer = setTimeout(() => SoulDom.error(""), 6000);
  }

  /* A short "✓ Saved" next to the buttons that saved; it fades after a few seconds. */
  static savedMark() {
    const mark = SoulDom.el("span", "self-center text-xs text-emerald-400 transition-opacity duration-500");
    mark.show = (text) => {
      clearTimeout(mark.timer);
      mark.textContent = `✓ ${text}`;
      mark.style.opacity = "1";
      mark.timer = setTimeout(() => {
        mark.style.opacity = "0";
        mark.timer = setTimeout(() => { mark.textContent = ""; }, 500); // after the fade: no empty gap left in the row
      }, 6000);
    };
    return mark;
  }

  /* After a form saved: a clear "✓ ..." line right under the row of the button that saved (`anchor`), held a moment
     so it's read, then gone; the caller closes the form after it. */
  static async done(anchor, message, ms = 2200) {
    document.getElementById("soul-done")?.remove();
    const box = SoulDom.el("div", "rounded-md border border-sky-400/60 bg-sky-400/10 px-3 py-2 text-sm font-medium text-sky-300 break-words", `✓ ${message}`);
    box.id = "soul-done";
    const row = anchor?.parentElement;
    if (!row) return SoulDom.notice(message);
    row.after(box);
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    await new Promise((resolve) => setTimeout(resolve, ms));
    box.remove();
  }

  /* An error on the form whose button met it: right under that button's row, until closed or the next click. */
  static formError(anchor, message) {
    const box = SoulDom.el("div", "flex items-start gap-2 rounded-md border border-warning-500/60 bg-slate-950 px-3 py-2 text-xs text-warning-400");
    box.id = "soul-form-error";
    const close = SoulDom.el("button", "shrink-0 rounded px-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200", "×");
    close.type = "button";
    close.title = "Close";
    close.addEventListener("click", () => box.remove());
    box.append(SoulDom.el("span", "min-w-0 flex-1 break-words", message), close);
    (anchor.parentElement || anchor).after(box);
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  /* An error inside the open side panel, under its title. */
  static panelError(panel, message) {
    const box = SoulDom.el("div", "flex items-start gap-2 rounded-md border border-warning-500/60 bg-slate-950 px-3 py-2 text-xs text-warning-400");
    box.id = "soul-side-error";
    const close = SoulDom.el("button", "shrink-0 rounded px-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200", "×");
    close.type = "button";
    close.title = "Close";
    close.addEventListener("click", () => box.remove());
    box.append(SoulDom.el("span", "min-w-0 flex-1 break-words", message), close);
    panel.firstChild.after(box);
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  static notice(message) {
    SoulDom.error(message, "notice");
  }
}
