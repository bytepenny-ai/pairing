/* Soul > Workflows: the list's per-row switch (2 per row by default, or 1), like Connectors' (soul_connectors.js).
   The search box next to it is in soul_workflows.js, where the cards are. */

class SoulWorkflowListBar {
  /* Workflows per row: 2 (default, on wide screens) or 1; remembered in this browser. */
  static columns(set) {
    try {
      if (set) localStorage.setItem("soul-workflow-columns", set);
      return localStorage.getItem("soul-workflow-columns") === "1" ? "1" : "2";
    } catch { return set || "2"; }
  }

  static gridClass(columns) {
    return columns === "2" ? "grid grid-cols-1 gap-2 lg:grid-cols-2" : "grid grid-cols-1 gap-2";
  }

  /* Two small buttons, as on Connectors (soul_connectors.js): 1 per row, 2 per row. */
  static columnSwitch(grid) {
    const box = SoulDom.el("div", "ml-auto flex shrink-0 overflow-hidden rounded-md border border-slate-700");
    const choices = [["1", "1 per row", "M4 5h16M4 12h16M4 19h16"], ["2", "2 per row", "M4 5h6M14 5h6M4 12h6M14 12h6M4 19h6M14 19h6"]];
    const paint = () => {
      const now = SoulWorkflowListBar.columns();
      for (const node of box.children) node.className = `px-2 py-1.5 ${node.dataset.columns === now ? "bg-slate-800 text-slate-100" : "text-slate-500 hover:text-slate-300"}`;
      grid.className = SoulWorkflowListBar.gridClass(now);
    };
    for (const [columns, title, path] of choices) {
      const node = SoulDom.el("button");
      node.type = "button";
      node.title = title;
      node.dataset.columns = columns;
      node.setAttribute("aria-label", title);
      node.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="${path}"/></svg>`; // fixed markup
      node.addEventListener("click", () => { SoulWorkflowListBar.columns(columns); paint(); });
      box.appendChild(node);
    }
    paint();
    return box;
  }
}
