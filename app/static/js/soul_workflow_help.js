/* The help texts of the workflow editor (the ? icons): what each part is, and where it fits in a run. One example
   runs through them: a new support ticket's id comes in, step "ticket" reads it, step "tell" posts it to Slack. */

const SOUL_WORKFLOW_HELP = {
  title: "workflows", tip: "How workflows work", heading: "How a workflow works",
  help: [
    "A workflow is a recipe that Soul runs for you, step by step, from top to bottom. Example: \"when a ticket comes in, read it in Zendesk, then post its subject to Slack\".",
    "A run starts with some input: from Save and run (the Test run values), a trigger (a schedule, a webhook), or a user starting it from Automations once it's published. Example input: {\"ticket_id\": 42}.",
    "Each step does one thing on one service, with one of your accounts: read a ticket, post a message, call an AI agent… Choose the account first, then the action, then fill in the action's fields.",
    "Fields pass data along the chain: {{ input.ticket_id }} takes a value from the run's input, and {{ steps.ticket.output.body.subject }} takes it from what the earlier step \"ticket\" returned.",
    "When the last step is done, the run gives back its Output (or the last step's result). Runs shows every run, step by step, with what each step got and returned: the place to look when something is wrong.",
    "Form and JSON edit the same workflow: switch any time. Saving makes a new version; runs already going keep theirs.",
  ],
};

const SOUL_FIELD_HELP = {
  name: [
    "The workflow's name: how triggers, Runs and (once published) users' Automations find it.",
    "Saving with a name that exists makes a new version of that workflow; to start another workflow, use a new name.",
  ],
  input: [
    "The values a run starts with: one field for each value a step asks each run. Here they're only for testing with Save and run; real runs get them from their trigger, or from the user who starts them.",
    "To ask a value each run, choose Ask each run on a step's field (or Insert a value asked each run, in text).",
  ],
  id: [
    "The step's short name (small letters, digits, _), like ticket or tell.",
    "Its result is kept under this name, so later steps can read it: {{ steps.ticket.output… }}. Runs shows each step by this name too.",
  ],
  account: [
    "Where this step works: one of the company's accounts on a service (from Connectors), or a service that needs no account (HTTP, AI agent).",
    "When the step runs, Soul signs in with this account; the step never sees the password or token. The Action list below then shows what this service can do.",
    "A service without an account yet is greyed out: connect one in Connectors first.",
  ],
  action: [
    "What this step does on the chosen service, like reading a ticket or posting a message.",
    "Its fields appear below. When the step runs, the action's result becomes {{ steps.<this id>.output… }} for the steps after it.",
  ],
  output: [
    "What the whole run gives back when the last step is done: what a user sees in Automations, and what Runs shows as the result.",
    "Empty: the last step's result as it is. Or pick the parts that matter, as JSON: {\"subject\": \"{{ steps.ticket.output.body.subject }}\"}.",
  ],
};

class SoulWorkflowHelp {
  /* The help of one action field: what it is, then where its value comes from. */
  static field(step, name, spec, action, asJson, hint) {
    return [
      spec.description || `The "${name}" value of ${action.title}.`,
      `${spec.required ? "Required" : "Optional"} · ${asJson ? "JSON" : spec.type}${hint ? ` · ${hint}` : ""}.`,
      `It's sent to the service when step "${step.id}" runs. Type it as it is, or take it from the run's input ({{ input.x }}) or from an earlier step's result ({{ steps.<id>.output… }}).`,
    ];
  }
}
