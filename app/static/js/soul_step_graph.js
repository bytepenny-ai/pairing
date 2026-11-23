/* A workflow's steps as a tree, as Soul runs them (soul/app/engine/graph.py, plans/branches.md): each step waits for
   the steps in its `after`, or for the step above it when it has none. Several steps after one step are branches;
   a step after several steps is a merge. Used by the form (soul_branch_fields.js), the Diagram and the run Summary. */

class SoulStepGraph {
  constructor(steps) {
    this.steps = steps;
    this.parents = new Map();
    this.children = new Map(steps.map((s) => [s.id, []]));
    steps.forEach((step, i) => {
      const parents = Array.isArray(step.after) ? step.after : i > 0 ? [steps[i - 1].id] : [];
      this.parents.set(step.id, parents);
      for (const parent of parents) this.children.get(parent)?.push(step.id);
    });
  }

  /* Whether any step uses branches: without them, everything reads as it always did. */
  get branched() {
    return this.steps.some((s) => (this.children.get(s.id) || []).length > 1 || (this.parents.get(s.id) || []).length > 1);
  }

  /* Rows of steps that can run at the same time: a step sits one row below the lowest step it waits for. */
  levels() {
    const level = new Map();
    for (const step of this.steps) {
      const parents = (this.parents.get(step.id) || []).filter((p) => level.has(p));
      level.set(step.id, parents.length ? Math.max(...parents.map((p) => level.get(p))) + 1 : 0);
    }
    const rows = [];
    for (const step of this.steps) (rows[level.get(step.id)] ||= []).push(step);
    return rows;
  }

  /* Every step it is sure to come after: the only ones whose results it can read. */
  ancestors(id) {
    const found = new Set();
    const todo = [...(this.parents.get(id) || [])];
    while (todo.length) {
      const parent = todo.pop();
      if (!found.has(parent)) { found.add(parent); todo.push(...(this.parents.get(parent) || [])); }
    }
    return found;
  }

  /* The step and every step that comes after it in the tree. */
  descendants(id) {
    const found = new Set();
    const todo = [...(this.children.get(id) || [])];
    while (todo.length) {
      const child = todo.pop();
      if (!found.has(child)) { found.add(child); todo.push(...(this.children.get(child) || [])); }
    }
    return found;
  }
}
