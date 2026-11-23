/* The help icon on a connector card ("How to connect"): a small floating window with the connector's steps (its YAML `help`), next
   to the link that opened it. Text only, so nothing from Soul is read as HTML. */

class SoulConnectorHelp {
  static current = null;

  static link(connector) {
    const size = connector.small ? "h-4 w-4" : "h-6 w-6"; // small: next to a form field's label
    const link = SoulDom.el("button", `flex ${size} shrink-0 items-center justify-center rounded-full text-brand-400 hover:bg-slate-800 hover:text-brand-300 transition-colors`);
    link.type = "button";
    link.title = connector.tip || "How to connect"; // tip and heading: the same window for other help (Workflows)
    link.setAttribute("aria-label", `${link.title}: ${connector.title}`);
    link.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" class="${connector.small ? "h-3.5 w-3.5" : "h-4 w-4"}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.3-2.5 3.9"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/></svg>`; // fixed markup
    link.addEventListener("click", (event) => {
      event.stopPropagation();
      SoulConnectorHelp.open(connector, link);
    });
    return link;
  }

  static open(connector, anchor) {
    SoulConnectorHelp.close();
    const redirect = `${location.origin}/soul/oauth/callback`;
    const panel = SoulDom.el("div", "fixed z-50 max-h-[70vh] overflow-y-auto rounded-lg border border-slate-700 bg-slate-900 p-3 shadow-xl space-y-2");
    // the size is set inline: Tailwind's browser build makes a new class only after the panel is shown, so the first
    // measure (place()) would see the wrong width
    panel.style.width = "22rem";
    panel.style.maxWidth = "calc(100vw - 2rem)";
    const head = SoulDom.el("div", "flex items-center justify-between gap-2");
    const close = SoulDom.el("button", "rounded px-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200", "×");
    close.type = "button";
    close.title = "Close";
    close.addEventListener("click", () => SoulConnectorHelp.close());
    head.append(SoulDom.el("p", "text-xs font-semibold text-slate-100", connector.heading || `Connect ${connector.title}`), close);
    const many = !connector.paragraphs && (connector.help || []).length > 1; // paragraphs: a field's help
    const steps = SoulDom.el(many ? "ol" : "div", `${many ? "list-decimal pl-4 " : ""}space-y-1.5 text-[11px] text-slate-300`);
    for (const step of connector.help || []) steps.appendChild(SoulDom.el(many ? "li" : "p", "", step.replaceAll("{redirect_uri}", redirect)));
    panel.append(head, steps);
    if (connector.help_url) {
      const go = SoulDom.el("a", "inline-block text-[11px] text-brand-400 hover:text-brand-300 underline underline-offset-2", "Open the page at the service ↗");
      go.href = connector.help_url;
      go.target = "_blank";
      go.rel = "noopener noreferrer";
      panel.appendChild(go);
    }
    document.body.appendChild(panel);
    SoulConnectorHelp.place(panel, anchor);
    requestAnimationFrame(() => SoulConnectorHelp.place(panel, anchor)); // again once the styles are in
    const outside = (event) => { if (!panel.contains(event.target)) SoulConnectorHelp.close(); };
    const escape = (event) => { if (event.key === "Escape") SoulConnectorHelp.close(); };
    document.addEventListener("click", outside);
    document.addEventListener("keydown", escape);
    SoulConnectorHelp.current = { panel, outside, escape };
  }

  /* Below the link, or above it when there's no room; kept inside the window. */
  static place(panel, anchor) {
    const at = anchor.getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    const left = Math.min(Math.max(8, at.right - box.width), window.innerWidth - box.width - 8); // opens leftward
    const below = at.bottom + 14;
    const top = below + box.height <= window.innerHeight - 8 ? below : Math.max(8, at.top - box.height - 14);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  static close() {
    const open = SoulConnectorHelp.current;
    if (!open) return;
    open.panel.remove();
    document.removeEventListener("click", open.outside);
    document.removeEventListener("keydown", open.escape);
    SoulConnectorHelp.current = null;
  }
}
