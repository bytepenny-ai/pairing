/* A panel sliding in from the right (an audit entry, a run). It closes with ×, Esc, or a click anywhere outside it.
   width: CSS, inline (Tailwind's browser build adds new classes late). */

class SoulSidePanel {
  static open(width, title, children, titleClass = "text-slate-100") {
    SoulSidePanel.close();
    const backdrop = SoulDom.el("div", "fixed inset-0 z-40 bg-black/30");
    backdrop.id = "soul-side-backdrop";
    backdrop.addEventListener("click", () => SoulSidePanel.close()); // a click on the rest of the screen
    const panel = SoulDom.el("aside", "fixed inset-y-0 right-0 z-50 overflow-y-auto border-l border-slate-700 bg-slate-900 p-4 shadow-2xl space-y-4");
    panel.id = "soul-side-panel";
    panel.style.width = `min(${width}, 100vw)`;
    const head = SoulDom.el("div", "flex items-start justify-between gap-2");
    const close = SoulDom.el("button", "rounded px-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200", "×");
    close.type = "button";
    close.title = "Close";
    close.addEventListener("click", () => SoulSidePanel.close());
    head.append(SoulDom.el("p", `min-w-0 break-words font-mono text-sm ${titleClass}`, title), close);
    panel.append(head, ...children);
    document.body.append(backdrop, panel);
    SoulSidePanel.escape = (e) => { if (e.key === "Escape") SoulSidePanel.close(); };
    document.addEventListener("keydown", SoulSidePanel.escape);
    return panel;
  }

  /* Name and value lines (values as plain text, never HTML). */
  static facts(pairs) {
    const list = SoulDom.el("dl", "space-y-1.5 text-xs");
    for (const [name, value] of pairs) {
      list.append(SoulDom.el("dt", "text-slate-500", name),
        SoulDom.el("dd", "whitespace-pre-wrap break-all font-mono text-[11px] text-slate-200", value));
    }
    return list;
  }

  static close() {
    document.getElementById("soul-side-panel")?.remove();
    document.getElementById("soul-side-backdrop")?.remove();
    if (SoulSidePanel.escape) document.removeEventListener("keydown", SoulSidePanel.escape);
  }
}
