"use client";
import { useEffect } from "react";

declare global { interface Window { earlyTap?: () => HTMLElement | null } }

/**
 * A page can be seen a second or two before its code has arrived, and a tap in that time would do nothing. This presses
 * the button again once the page works. Only for buttons where a second press changes nothing: a size, or a step.
 */
export function EarlyTap() {
  useEffect(() => { const b = window.earlyTap?.(); if (b?.isConnected) b.click(); }, []);
  return null;
}
