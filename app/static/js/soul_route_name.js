/* A route's name and ID. People see and pick the name; the ID stays the same for good, so apps outside send that one.
   Renaming goes first when a form is saved: Soul keeps the ID and the usage, and everything naming the route follows. */
class SoulRouteName {
  static NEW = "Route name (what people and workflows see; empty: the model's name)";

  /* The name field of a route form. Routes made from Matricxon's models keep the model's name (`fixed`). */
  static field(route, fixed = false) {
    const label = !route ? SoulRouteName.NEW
      : fixed ? "Route name (from Matricxon's model: it can't change)" : "Route name (you can change it: what uses it follows)";
    const name = SoulDom.input(label, { placeholder: "e.g. fast", value: route?.name || "" });
    name.field.disabled = Boolean(route) && fixed;
    return name;
  }

  /* Renames the route when the form has a new name; returns the name to save under. */
  static async save(route, typed, fallback) {
    const name = typed.trim() || route?.name || fallback;
    if (!route || name === route.name) return name;
    const moved = await SoulApi.post("gateway/route-rename", { from_name: route.name, to_name: name });
    route.name = name; // saving again after an error must not rename again
    if (moved.workflows.length) SoulDom.notice(`Renamed. ${moved.workflows.join(", ")} now use "${name}".`);
    return name;
  }

  static copy(route) {
    const button = SoulDom.button("Copy ID", async (node) => {
      await SoulClipboard.copy(route.id);
      node.textContent = "Copied";
      setTimeout(() => { node.textContent = "Copy ID"; }, 1500);
    });
    button.title = `The ID of "${route.name}", for apps outside Soul: send it as "model". It stays the same when you rename the route.`;
    return button;
  }
}
