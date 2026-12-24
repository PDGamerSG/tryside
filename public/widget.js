/* Tryside product-page widget. Usage:
   <button data-tryside data-kind="trousers" data-sex="f" data-fabric="rigid-denim" data-title="High-waist jean"
     data-photo="/photos/jean.jpg" data-sizes="S: waist 70, hip 98, thigh 58; M: waist 75, hip 103, thigh 61">Test it in motion</button>
   <script async src="https://YOUR-TRYSIDE-HOST/widget.js"></script>
   Sizes are the garment's own measurements all the way round, in centimetres. Not the body sizes many charts show, and twice a width laid flat. data-tryside="GARMENT_ID" opens one of Tryside's own garments instead. */
(() => {
  const origin = new URL(document.currentScript.src).origin;
  let dialog, garment;
  /** The photo is fetched by the store's own page, so it needs no special headers unless it lives on another host. */
  const read = async (button) => {
    const { title, kind, sex, fabric, sizes, color, photo } = button.dataset;
    const picture = photo ? await fetch(photo, { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.blob() : null)).catch(() => null) : null;
    if (photo && !picture) console.warn("Tryside: the photo in data-photo could not be loaded, so the test uses a plain colour.");
    return { type: "tryside:garment", button: { title, kind, sex, fabric, sizes, color }, photo: picture };
  };
  addEventListener("message", async (e) => {
    const frame = dialog?.querySelector("iframe");
    if (e.origin !== origin || e.source !== frame?.contentWindow || e.data?.type !== "tryside:ready") return;
    const mine = garment, message = await mine;
    // A slow photo must not reach the window of a button pressed later.
    if (message && mine === garment) frame.contentWindow.postMessage(message, origin);
  });
  const open = (from) => {
    // React writes a bare data-tryside as "true".
    const id = from.dataset.tryside === "true" ? "" : from.dataset.tryside;
    garment = id ? null : read(from);
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.setAttribute("aria-label", "Movement test");
      dialog.style.cssText = "width:min(96vw,1320px);height:min(94dvh,900px);max-width:none;max-height:none;padding:0;border:0;border-radius:3px;overflow:hidden;background:#9fc3de";
      const close = document.createElement("button");
      close.type = "button";
      close.setAttribute("aria-label", "Close");
      close.textContent = "×";
      close.style.cssText = "position:absolute;z-index:1;top:12px;right:12px;width:44px;height:44px;border:0;border-radius:3px;background:#101b3b;color:#fff;font:24px/1 system-ui;cursor:pointer";
      close.onclick = () => dialog.close();
      const frame = document.createElement("iframe");
      frame.title = "Tryside movement test";
      frame.style.cssText = "width:100%;height:100%;border:0;display:block";
      dialog.append(close, frame);
      dialog.addEventListener("close", () => { garment = null; frame.src = "about:blank"; });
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
