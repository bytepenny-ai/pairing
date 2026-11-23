/* Soul's connection forms, split from soul_ui.js for size: editing a saved account's values (SoulConnectionEditor)
   and its "Test" button and result line (SoulConnectionTest). Used by soul_connectors.js and soul_provider_keys.js;
   needs soul_ui.js (SoulApi, SoulDom) first. */

/* Editing a saved connection (Soul > Connectors, Automations > My connectors): rename it, or type all of its secret
   fields anew. A saved secret is never shown or sent back, so empty fields keep it. OAuth ones are renamed only. */
class SoulConnectionEditor {
  static open(box, connection, connector, onDone) {
    const name = SoulDom.input("Name", { value: connection.name });
    const oauth = connector?.auth === "oauth2";
    const fields = {};
    const secretBox = SoulDom.el("div", "space-y-3");
    if (!oauth) {
      for (const field of connector?.secret_fields || []) {
        const plain = (connector.plain_fields || []).includes(field);
        const input = SoulDom.input(`New ${field}`, { type: plain ? "text" : "password", placeholder: "leave empty to keep the saved one" });
        fields[field] = input.field;
        secretBox.appendChild(input.wrap);
      }
    }
    const typedValues = () => {
      const typed = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.value]));
      const filled = Object.values(typed).filter((v) => v.trim()).length;
      if (filled && filled < Object.keys(typed).length) throw new Error("Fill in all the secret fields, or none to keep the saved ones.");
      return { typed, filled };
    };
    const result = SoulConnectionTest.line();
    const buttons = SoulDom.el("div", "flex flex-wrap gap-2 pt-1");
    buttons.append(
      SoulDom.button("Save changes", async (node) => {
        const { typed, filled } = typedValues();
        await SoulApi.put(`connections/${connection.id}`, { name: name.field.value.trim(), secret: filled ? typed : null });
        await SoulDom.done(node, "Saved.");
        await onDone();
      }, "primary"),
      SoulConnectionTest.button(() => { // the typed login when given, else the saved one
        const { typed, filled } = typedValues();
        return filled ? SoulApi.post(`connectors/${connection.connector}/test`, { secret: typed })
          : SoulApi.post(`connections/${connection.id}/test`);
      }, result),
      SoulDom.button("Cancel", () => onDone()),
    );
    const frame = SoulDom.el("div", "space-y-3 rounded-md border border-slate-700 px-3 py-3"); // like the connect form
    frame.append(
      SoulDom.el("p", "text-xs font-semibold text-slate-200", `Edit "${connection.name}"`),
      SoulDom.el("p", "text-[11px] text-slate-500", oauth
        ? "Signs in with OAuth: only the name can change here. Test checks the saved sign-in. To sign in again, delete it and connect again."
        : "The saved secret is never shown. Type all of its fields to replace it, or leave them empty to keep it. Test checks what you typed, or the saved one."),
      name.wrap, ...(secretBox.childElementCount ? [secretBox] : []), buttons, result,
    );
    box.replaceChildren(frame);
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

/* Test buttons: Soul makes one harmless call to the service with a login, saved (connections/{id}/test) or typed into
   a form and not saved yet (connectors/{name}/test, gateway/provider-keys/test). The answer shows in `line`. */
class SoulConnectionTest {
  static line() {
    return SoulDom.el("div", "hidden text-[11px] break-words");
  }

  static saved(connection, line) {
    return SoulConnectionTest.button(() => SoulApi.post(`connections/${connection.id}/test`), line);
  }

  /* run: makes the call and gives Soul's answer ({ok, message}). */
  static button(run, line) {
    return SoulDom.button("Test", async () => {
      line.className = "text-[11px] break-words text-slate-400";
      line.textContent = "Testing…";
      try {
        const check = await run();
        line.className = `text-[11px] break-words ${check.ok ? "text-emerald-400" : "text-red-400"}`;
        line.replaceChildren(SoulDom.el("p", "", check.message));
        if (check.access?.length) line.appendChild(SoulAccess.list(check.access)); // what it can reach
      } catch (error) {
        line.className = "text-[11px] break-words text-red-400";
        line.textContent = error.message;
      }
    });
  }
}
