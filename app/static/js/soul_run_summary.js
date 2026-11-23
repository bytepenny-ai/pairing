/* Soul > Runs > a run's side panel: what happened, in plain sentences, from the run's own record (no AI). Follows the
   workflow version it ran, step by step: what each step did, was skipped, failed or never reached. With branches
   (soul_step_graph.js) it says where the run split and merged, and a stopped step holds only the steps after it. */

class SoulRunSummary {
  /* detail: Soul's runs/{id} answer (run, steps, workflow, version, definition); who: the starter's name, if known. */
  static build(detail, who) {
    const { run, steps } = detail;
    const records = Object.fromEntries(steps.map((s) => [s.step_key, s]));
    const lines = [SoulRunSummary.start(run, detail, who)];
    const definedSteps = detail.definition?.steps || steps.filter((s) => !s.step_key.includes("#")).map((s) => ({ id: s.step_key, use: "" }));
    const graph = new SoulStepGraph(definedSteps);
    const stopped = new Set();
    for (const step of definedSteps) {
      const held = graph.branched ? [...graph.ancestors(step.id)].some((id) => stopped.has(id)) : stopped.size > 0;
      const line = SoulRunSummary.step(step, records, steps, held);
      if (line.stops) stopped.add(step.id);
      lines.push(line.text + (graph.branched ? SoulRunSummary.place(step, graph) : ""));
    }
    lines.push(SoulRunSummary.end(run));
    const box = SoulDom.el("div", "space-y-1 rounded-md border border-slate-700 bg-slate-950/60 px-3 py-2");
    box.appendChild(SoulDom.el("p", "text-xs font-medium text-slate-200", "Summary"));
    const list = SoulDom.el("ul", "list-disc pl-4 space-y-1 text-xs text-slate-300");
    for (const text of lines.filter(Boolean)) list.appendChild(SoulDom.el("li", "break-words", text));
    box.appendChild(list);
    return box;
  }

  static start(run, detail, who) {
    const when = run.started_at || run.created_at;
    const what = detail.workflow ? `"${detail.workflow}" (version ${detail.version})` : "This run";
    const by = who ? ` by ${who}` : run.started_by ? " by a user" : " by a trigger or an admin";
    const inputs = Object.entries(run.input || {}).map(([k, v]) => `${k} = ${SoulRunSummary.short(v)}`);
    return `${what} was started${by} ${when ? `on ${new Date(when).toLocaleString()}` : ""}${inputs.length ? `, with ${inputs.join(", ")}` : ", with no input"}.`;
  }

  static step(step, records, all, stopped) {
    const name = `${SoulRunSummary.title(step.use)} (${step.id})`;
    const record = records[step.id];
    const items = all.filter((s) => s.step_key.startsWith(`${step.id}#`));
    if (!record && !items.length) {
      return { text: stopped ? `${name} didn't run: an earlier step stopped the run.` : `${name} hasn't run yet.` };
    }
    if (record?.status === "skipped") {
      const why = record.error === "Skipped with its branch" ? "a step before it skipped its branch" : "its condition didn't hold";
      return { text: `${name} was skipped: ${why}.` };
    }
    if (record?.status === "failed" || (!record && items.some((i) => i.status === "failed"))) {
      const failed = record?.status === "failed" ? record : items.find((i) => i.status === "failed");
      const waiting = (failed.error || "").startsWith("Waiting:");
      if (waiting) return { text: `${name} is waiting: ${failed.error.replace("Waiting: ", "")}.`, stops: true };
      const tries = failed.attempt > 1 ? ` after ${failed.attempt} attempts` : "";
      return { text: `${name} failed${tries}: ${SoulRunSummary.why(failed.error)}`, stops: true };
    }
    if (record?.status === "running" || (!record && items.length)) {
      return { text: items.length ? `${name} is going through its items (${items.length} so far).` : `${name} is running.` };
    }
    return { text: `${name}: ${SoulRunSummary.did(step, record, items)}` };
  }

  /* What a finished step did, from its result. */
  static did(step, record, items) {
    if (items.length || step.for_each) {
      const done = items.filter((i) => i.status === "succeeded").length;
      const skipped = items.filter((i) => i.status === "skipped").length;
      return items.length ? `ran for ${done} item${done === 1 ? "" : "s"}${skipped ? ` (${skipped} skipped by its condition)` : ""}.` : "had no items to go over.";
    }
    const out = record.output;
    if (step.use === "agent.run" && out) {
      const tools = (out.tool_calls || []).length;
      return `the AI answered in ${out.turns || 1} turn${out.turns === 1 ? "" : "s"}${tools ? `, using ${tools} tool call${tools === 1 ? "" : "s"}` : ""}: "${SoulRunSummary.short(out.answer, 120)}"`;
    }
    const value = out && "value" in out ? out.value : out?.body;
    if (Array.isArray(value)) return `found ${value.length} item${value.length === 1 ? "" : "s"}.`;
    if (out && "status" in out && !("value" in out)) return `done (the service answered ${out.status}).`;
    return "done.";
  }

  /* Where a step sits among branches: where the run split, and what a merge waited for. */
  static place(step, graph) {
    const parents = graph.parents.get(step.id) || [];
    const children = graph.children.get(step.id) || [];
    const parts = [];
    if (parents.length > 1) parts.push(`It waited for ${step.merge === "first" ? "the first of " : ""}${parents.join(" and ")}.`);
    if (children.length > 1) parts.push(`Then the run split: ${children.join(", ")} ran at the same time.`);
    return parts.length ? ` ${parts.join(" ")}` : "";
  }

  static end(run) {
    const start = run.started_at ? new Date(run.started_at) : null;
    const took = start && run.finished_at ? ` in ${((new Date(run.finished_at) - start) / 1000).toFixed(1)} s` : "";
    const ends = {
      succeeded: `Finished${took}: everything worked.`,
      failed: `Stopped${took}${/^Step (\S+) failed/.test(run.error || "") ? ` at step ${run.error.match(/^Step (\S+)/)[1]}` : `: ${SoulRunSummary.why(run.error)}`}.`,
      cancelled: `Cancelled${took}.`,
      waiting: "Waiting, and goes on by itself (an approval, a retry, or the vault being unsealed).",
      running: "Still running.",
      queued: "Waiting for a worker to start it.",
    };
    return ends[run.status] || run.status;
  }

  /* An action's name: Soul's title when the page knows it (Soul > Runs), else from its key ("slack.post_message"). */
  static title(use) {
    if (!use) return "A step";
    if (use === "agent.run") return "AI agent";
    const known = typeof SoulWorkflowForm !== "undefined" && SoulWorkflowForm.cache?.actions.get(use);
    if (known) return known.title;
    const [service, action = ""] = use.split(".");
    return `${service.charAt(0).toUpperCase()}${service.slice(1)}: ${action.replaceAll("_", " ")}`;
  }

  /* A failure in words; the service's own answer stays in the step's details below. */
  static why(error) {
    const text = error || "";
    const status = text.match(/HTTP (\d{3})/)?.[1];
    if (status === "401" || status === "403") return `the service refused: no permission (HTTP ${status}).`;
    if (status === "404") return "the service didn't find it (HTTP 404).";
    if (status === "429") return "the service said too many requests: try later.";
    if (status?.startsWith("5")) return `the service had a problem on its side (HTTP ${status}).`;
    if (status?.startsWith("4")) return `the service refused the request (HTTP ${status}): see the step's details.`;
    if (/no answer in|timed? ?out/i.test(text)) return "the service didn't answer in time.";
    return `${SoulRunSummary.short(text, 160)}`;
  }

  static short(value, max = 60) {
    const raw = typeof value === "string" ? value : JSON.stringify(value);
    const text = raw && raw.replace(/[*`#]+/g, "").replace(/\s+/g, " ").trim(); // one plain line, without Markdown
    return text && text.length > max ? `${text.slice(0, max)}…` : text || "";
  }
}
