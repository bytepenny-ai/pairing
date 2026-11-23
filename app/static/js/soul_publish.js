/* Soul > Workflows > Publish: makes a workflow available on the Automations page of every user or of some groups' members, with a form built
   from its inputs; "chats can use it" also offers it as a tool in chats with tools on. Runs then happen as the user
   who started them (their own connections, their approvals). */

class SoulPublishForm {
  /* "How users run it": any time (with an optional limit per user), once per user, or once for the group. Soul
     counts runs from this publish on, so saving again starts a new round. */
  static howOften(published) {
    const css = "rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100";
    const box = SoulDom.el("div", "space-y-2 rounded-md border border-slate-700 px-3 py-2");
    const mode = SoulDom.el("select", `${css} w-full`);
    for (const [value, label] of [["any", "Any time: a tool users run whenever they need it"],
      ["once_per_user", "Once per user: it leaves the user's Automations list when their run succeeds"],
      ["once_for_group", "Once for the group: it leaves everyone's Automations list when anyone's run succeeds"],
      ["results_only", "Results only: not in their Automations list; runs by admins and triggers show in their My runs"]]) mode.appendChild(new Option(label, value));
    mode.value = published?.run_mode || "any";
    const count = SoulDom.el("input", `${css} w-20`);
    count.type = "number";
    count.min = "0";
    count.value = String(published?.limit_runs || 0);
    const per = SoulDom.el("select", css);
    per.append(new Option("hour", "hour"), new Option("day", "day"));
    per.value = published?.limit_per || "day";
    const limit = SoulDom.el("div", "flex flex-wrap items-center gap-2 text-xs text-slate-400");
    limit.append("At most", count, "runs per user per", per, SoulDom.el("span", "text-[11px] text-slate-500", "(0: no limit)"));
    const sync = () => limit.classList.toggle("hidden", mode.value !== "any");
    mode.addEventListener("change", sync);
    sync();
    box.append(SoulDom.el("p", "text-xs font-medium text-slate-200", "How users run it"), mode, limit,
      SoulDom.el("p", "text-[11px] text-slate-500", "Failed runs don't count. Saving these settings again starts a new round."));
    const values = () => ({ run_mode: mode.value, limit_runs: Math.max(0, Math.floor(Number(count.value) || 0)), limit_per: per.value });
    return { box, values };
  }

  /* The names the workflow reads as {{ input.<name> }}. */
  static readNames(definition) {
    return [...new Set([...JSON.stringify(definition || {}).matchAll(/\{\{\s*input\.([A-Za-z0-9_]+)/g)].map((m) => m[1]))];
  }

  static async open(workflows, name, published) {
    const box = workflows.editorEl;
    const groups = await api("/api/groups");
    const chosen = new Set(published?.groups || []);
    const groupBox = SoulDom.el("div", "space-y-1 rounded-md border border-slate-700 px-3 py-2");
    groupBox.appendChild(SoulDom.el("p", "text-xs font-medium text-slate-200", "Who gets it"));
    groupBox.appendChild(SoulDom.el("p", "text-[11px] text-slate-500", "Tick groups to give it only to their members; tick none to give it to every user."));
    for (const group of groups) {
      const label = SoulDom.el("label", "flex items-center gap-2 text-xs text-slate-300");
      const tick = SoulDom.el("input");
      tick.type = "checkbox";
      tick.value = group.id;
      tick.checked = chosen.has(group.id);
      label.append(tick, document.createTextNode(`${group.name} (${group.member_ids.length})`));
      groupBox.appendChild(label);
    }
    if (!groups.length) groupBox.appendChild(SoulDom.el("p", "text-[11px] text-slate-500", "No groups yet (Admin settings > Users > Groups)."));
    const title = SoulDom.input("Title users see", { value: published?.title || name });
    const description = SoulDom.input("Description", { value: published?.description || "" });
    const reads = SoulPublishForm.readNames(workflows.definitions?.[name]);
    const inputs = new SoulPublishInputs(reads, published?.inputs, SoulParamField.places(workflows.definitions?.[name])); // plain fields
    const often = SoulPublishForm.howOften(published);
    const toolRow = SoulDom.el("label", "flex items-center gap-2 text-xs text-slate-300");
    const asTool = SoulDom.el("input");
    asTool.type = "checkbox";
    asTool.checked = Boolean(published?.as_tool);
    toolRow.append(asTool, document.createTextNode("Chats can use it as a tool (for the user who's chatting)"));
    const row = SoulDom.el("div", "flex flex-wrap gap-2");
    row.appendChild(SoulDom.button(published ? "Save" : "Publish", async (node) => {
      const parsed = inputs.values();
      await SoulApi.put(`published/${encodeURIComponent(name)}`, {
        title: title.field.value.trim(), description: description.field.value.trim(), inputs: parsed, as_tool: asTool.checked, ...often.values(),
        groups: [...groupBox.querySelectorAll("input:checked")].map((t) => t.value),
      });
      const picked = [...groupBox.querySelectorAll("input:checked")].map((t) => t.parentElement.textContent.replace(/ \(\d+\)$/, ""));
      const who = picked.length ? `the members of ${picked.join(", ")}` : "every user";
      await SoulDom.done(node, `Published: "${title.field.value.trim()}" is now on the Automations page of ${who}.`, 3000);
      workflows.close();
      await workflows.load();
    }, "primary"));
    if (published) {
      row.appendChild(SoulDom.button("Unpublish", async (node) => {
        if (!confirm("Remove it from users' Automations (and chats)?")) return;
        await SoulApi.del(`published/${encodeURIComponent(name)}`);
        await SoulDom.done(node, "Unpublished: users don't see it anymore.");
        workflows.close();
        await workflows.load();
      }, "danger"));
    }
    row.appendChild(SoulDom.button("Close", () => workflows.close()));
    box.classList.remove("hidden");
    box.replaceChildren(
      SoulDom.el("h3", "text-sm font-semibold text-slate-200", `Publish "${name}"`),
      SoulDom.el("p", "text-[11px] text-slate-500",
        "Its steps get the inputs as {{ input.<name> }}. A step with \"connection\": \"@me\" uses the running user's own account."),
      groupBox, often.box, title.wrap, description.wrap, inputs.box, toolRow, row,
    );
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}
