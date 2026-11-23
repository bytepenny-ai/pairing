/* Soul > Workflows and Triggers: "Ask the helper". A person describes an automation; pAIring's model answers with
   the steps to take and a draft (routers/soul_helper.py). One box, moved between the two views, so a conversation
   carries on: follow-ups send the current draft and the last turns. Nothing is saved until the editor's Save. */

class SoulHelperBox {
  constructor(page) {
    this.page = page;
    this.history = [];
    this.answer = null;
    this.el = SoulDom.el("div", "rounded-lg border border-brand-500/40 bg-slate-900 px-4 py-3 space-y-3");
    const head = SoulDom.el("div", "flex items-center justify-between gap-2");
    const title = SoulDom.el("div", "flex items-center gap-1.5");
    title.append(SoulDom.el("h3", "text-sm font-semibold text-slate-100", "Ask the helper"), SoulConnectorHelp.link({
      title: "the helper", tip: "What the helper does", heading: "Ask the helper", paragraphs: true, help: [
        "Describe what you want automated, in your own words and language: what starts it, what to read, what to check, what to do.",
        "The helper (pAIring's own model, or the AI route shown on the ⚙ badge) answers with the steps to take in order, what to connect first, and a draft workflow and trigger built from Soul's real connectors and your accounts. Soul checks the draft before you see it.",
        "Open the draft in the editor, look it over, then Save and run. Ask follow-ups to change it (\"also post to #ops\"). Nothing is saved until you press Save.",
      ],
    }));
    title.appendChild(new SoulHelperEngineBadge().el); // which engine answers; admins change it there
    this.newButton = SoulDom.button("New question", () => this.reset());
    this.newButton.classList.add("hidden");
    head.append(title, this.newButton);
    this.input = SoulDom.el("textarea", "w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 min-h-[4.5rem] resize-y");
    this.input.placeholder = "Like: every morning read #support in Slack; if a message says urgent, open a Zendesk ticket and tell #oncall";
    const row = SoulDom.el("div", "flex flex-wrap items-center gap-3");
    this.status = SoulDom.el("span", "text-[11px] text-slate-500");
    row.append(SoulDom.button("Ask", () => this.ask(), "primary"), this.status);
    this.result = SoulDom.el("div", "space-y-3");
    this.el.append(head, this.input, row, this.result);
  }

  mount(container) {
    if (container && this.el.parentElement !== container) container.appendChild(this.el);
  }

  reset() {
    this.history = [];
    this.answer = null;
    this.result.replaceChildren();
    this.input.value = "";
    this.newButton.classList.add("hidden");
  }

  async ask() {
    const request = this.input.value.trim();
    if (request.length < 3) throw new Error("Describe what you want to automate first");
    if (request.length > 12000) throw new Error(`The request is ${request.length.toLocaleString()} characters; at most 12,000 fit. Shorten it, or send it in two parts.`); // schemas/soul_helper.py
    const draft = this.answer && (this.answer.workflow || this.answer.trigger) ? { workflow: this.answer.workflow, trigger: this.answer.trigger } : null;
    const started = Date.now();
    const tick = () => {
      const seconds = Math.round((Date.now() - started) / 1000);
      this.status.textContent = `Thinking… ${seconds} s. A local model can take a few minutes; you can keep working meanwhile.`;
    };
    tick();
    const timer = setInterval(tick, 1000);
    try {
      const answer = await api("/api/soul/helper", { method: "POST", body: JSON.stringify({ request, draft, history: this.history }) });
      this.history = [...this.history, { role: "user", content: request }, { role: "assistant", content: answer.summary || "" }].slice(-10);
      this.answer = answer;
      this.input.value = "";
      this.newButton.classList.remove("hidden");
      this.show(answer);
      this.status.textContent = `Answered by ${answer.model}. Ask a follow-up to change it.`;
    } catch (error) {
      this.status.textContent = "";
      throw error;
    } finally {
      clearInterval(timer);
    }
  }

  show(answer) {
    const parts = [];
    if (answer.summary) parts.push(SoulDom.el("p", "text-sm text-slate-200", answer.summary));
    parts.push(...this.list("Before you start", answer.prerequisites, "text-amber-300"));
    parts.push(...this.list("Steps", answer.plan, "text-slate-300", true));
    parts.push(...this.list("To decide", answer.questions, "text-slate-300"));
    parts.push(...this.list("Soul's check found", answer.problems, "text-amber-400"));
    const buttons = SoulDom.el("div", "flex flex-wrap gap-2");
    if (answer.workflow) buttons.appendChild(SoulDom.button(`Open "${answer.workflow.name || "workflow"}" in the editor`, () => this.openWorkflow(), "primary"));
    if (answer.trigger) buttons.appendChild(SoulDom.button(`Set up the ${answer.trigger.kind} trigger`, () => this.openTrigger()));
    if (buttons.childElementCount) parts.push(buttons);
    if (answer.recipes?.length) parts.push(SoulDom.el("p", "text-[11px] text-slate-500", `Based on: ${answer.recipes.join(" · ")}`));
    this.result.replaceChildren(...parts);
  }

  list(title, items, color, numbered = false) {
    if (!items?.length) return [];
    const box = SoulDom.el("div", "space-y-1");
    const list = SoulDom.el(numbered ? "ol" : "ul", `${numbered ? "list-decimal" : "list-disc"} pl-5 space-y-1 text-xs ${color}`);
    for (const item of items) list.appendChild(SoulDom.el("li", "", item));
    box.append(SoulDom.el("p", "text-xs font-medium text-slate-400", title), list);
    return [box];
  }

  async openWorkflow() {
    const { name, definition } = this.answer.workflow;
    await this.page.show("workflows");
    this.page.views.workflows.edit(name || "", definition);
  }

  async openTrigger() {
    const name = this.answer.workflow?.name;
    const saved = (await SoulApi.get("workflows")).map((w) => w.workflow_name);
    if (!name || !saved.includes(name)) throw new Error("Save the workflow first: open it in the editor and press Save, then set up its trigger.");
    await this.page.show("triggers");
    this.page.views.triggers.renderForm(saved, null, { workflow: name, ...this.answer.trigger });
  }
}
