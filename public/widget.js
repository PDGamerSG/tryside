/* Tryside product-page widget. Usage:
   <button data-tryside="GARMENT_ID">Test it in motion</button>
   <script async src="https://YOUR-TRYSIDE-HOST/widget.js"></script> */
(() => {
  const origin = new URL(document.currentScript.src).origin;
  let dialog;
  const open = (id, from) => {
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.setAttribute("aria-label", "Movement test");
      dialog.style.cssText = "width:min(96vw,1320px);height:min(94dvh,900px);max-width:none;max-height:none;padding:0;border:0;border-radius:20px;overflow:hidden;background:#ffcf12";
      const close = document.createElement("button");
      close.type = "button";
      close.setAttribute("aria-label", "Close");
      close.textContent = "×";
      close.style.cssText = "position:absolute;z-index:1;top:12px;right:12px;width:44px;height:44px;border:0;border-radius:50%;background:#000;color:#fff;font:24px/1 system-ui;cursor:pointer";
      close.onclick = () => dialog.close();
      const frame = document.createElement("iframe");
      frame.title = "Tryside movement test";
      frame.style.cssText = "width:100%;height:100%;border:0;display:block";
      dialog.append(close, frame);
      dialog.addEventListener("close", () => { frame.src = "about:blank"; });
      document.body.append(dialog);
    }
    dialog.querySelector("iframe").src = `${origin}/widget/${encodeURIComponent(id)}`;
    dialog.addEventListener("close", () => from.focus(), { once: true });
    dialog.showModal();
  };
  document.addEventListener("click", (e) => {
    const button = e.target.closest?.("[data-tryside]");
    if (button) { e.preventDefault(); open(button.dataset.tryside, button); }
  });
})();
