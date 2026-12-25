/* Tryside product-page widget. Usage:
   <button data-tryside data-kind="trousers" data-sex="f" data-fabric="rigid-denim" data-title="High-waist jean"
     data-photo="/photos/jean.jpg" data-sizes="S: waist 70, hip 98, thigh 58; M: waist 75, hip 103, thigh 61">Test it in motion</button>
   <script async src="https://YOUR-TRYSIDE-HOST/widget.js"></script>
   Sizes are the garment's own measurements all the way round, in centimetres. Not the body sizes many charts show, and twice a width laid flat. data-tryside="GARMENT_ID" opens one of Tryside's own garments instead. */
(() => {
  const origin = new URL(document.currentScript.src).origin;
  let dialog, garment, opener, advice;
  /** The photo is fetched by the store's own page, so it needs no special headers unless it lives on another host. */
  const read = async (button) => {
    const { title, kind, sex, fabric, sizes, color, photo } = button.dataset;
    const picture = photo ? await fetch(photo, { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.blob() : null)).catch(() => null) : null;
    if (photo && !picture) console.warn("Tryside: the photo in data-photo could not be loaded, so the test uses a plain colour.");
    return { type: "tryside:garment", button: { title, kind, sex, fabric, sizes, color }, photo: picture };
  };
  addEventListener("message", async (e) => {
    const frame = dialog?.querySelector("iframe");
    // The shopper pressed the button that takes the advised size.
    if (e.origin === origin && e.source === frame?.contentWindow && e.data?.type === "tryside:choose" && typeof e.data.size === "string") { advice = e.data.size.slice(0, 20); dialog.close(); return; }
    // The size it advised, or none, and nothing about the shopper's body.
    if (e.origin === origin && e.source === frame?.contentWindow && e.data?.type === "tryside:advice") { advice = typeof e.data.size === "string" ? e.data.size.slice(0, 20) : null; return; }
    if (e.origin !== origin || e.source !== frame?.contentWindow || e.data?.type !== "tryside:ready") return;
    const mine = garment, message = await mine;
    // A slow photo must not reach the window of a button pressed later.
    if (message && mine === garment) frame.contentWindow.postMessage(message, origin);
  });
  const open = (from) => {
    // React writes a bare data-tryside as "true".
    const id = from.dataset.tryside === "true" ? "" : from.dataset.tryside;
    garment = id ? null : read(from);
    opener = from; advice = null;
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.setAttribute("aria-label", "Movement test");
      // Everything a store's own styles might have reset is set here again.
      dialog.style.cssText = "position:fixed;inset:0;margin:auto;width:min(96vw,1320px);height:min(94dvh,900px);max-width:none;max-height:none;padding:0;border:0;border-radius:3px;overflow:hidden;background:#9fc3de;color:#101b3b";
      dialog.dataset.trysideWindow = "";
      const look = document.createElement("style");
      look.textContent = "dialog[data-tryside-window]::backdrop{background:rgb(16 27 59/.6)}@media(max-width:640px){dialog[data-tryside-window]{width:100vw!important;height:100dvh!important;border-radius:0!important}}";
      const bar = document.createElement("div");
      bar.style.cssText = "display:flex;align-items:center;justify-content:space-between;height:48px;padding:0 2px 0 20px;font:600 15px/1 system-ui,sans-serif";
      bar.append("Tryside movement test");
      const close = document.createElement("button");
      close.type = "button";
      close.setAttribute("aria-label", "Close");
      close.textContent = "\u00d7";
      close.style.cssText = "width:44px;height:44px;padding:0;border:0;border-radius:3px;background:#101b3b;color:#fff;font:24px/1 system-ui;cursor:pointer";
      close.onclick = () => dialog.close();
      bar.append(close);
      const frame = document.createElement("iframe");
      frame.title = "Tryside movement test";
      frame.style.cssText = "width:100%;height:calc(100% - 48px);border:0;display:block";
      dialog.append(look, bar, frame);
      dialog.addEventListener("close", () => {
        garment = null; frame.src = "about:blank";
        // A store can listen for this on its button, to select the size for the shopper.
        if (advice) opener.dispatchEvent(new CustomEvent("tryside:advice", { bubbles: true, detail: { size: advice } }));
      });
      document.body.append(dialog);
    }
    dialog.querySelector("iframe").src = `${origin}/widget/${id ? encodeURIComponent(id) : "own"}`;
    dialog.addEventListener("close", () => from.focus(), { once: true });
    dialog.showModal();
  };
  document.addEventListener("click", (e) => {
    const button = e.target.closest?.("[data-tryside]");
    if (button) { e.preventDefault(); open(button); }
  });
})();
