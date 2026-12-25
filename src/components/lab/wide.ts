import { useSyncExternalStore } from "react";

const watch = (query: string) => {
  const listen = (f: () => void) => { const m = window.matchMedia(query); m.addEventListener("change", f); return () => m.removeEventListener("change", f); };
  return () => useSyncExternalStore(listen, () => window.matchMedia(query).matches, () => true);
};
/** The controls lie over the stage, with the results beside it. */
export const useDesk = watch("(min-width: 1024px)");
/** There is room on the stage for a full-length photo next to the dummy. In a smaller window the photo stays in the side panel. */
export const useRoomForPhoto = watch("(min-width: 1280px) and (min-height: 800px)");
