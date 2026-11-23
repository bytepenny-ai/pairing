/* Copying a value: the clipboard API where the page is allowed it (https or localhost), else the older select-and-copy,
   which also works on a plain http address. */
class SoulClipboard {
  static async copy(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const area = SoulDom.el("textarea", "fixed -left-[9999px] top-0");
    area.value = text;
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    if (!done) throw new Error("Copying didn't work here: select the value and copy it by hand.");
  }
}
