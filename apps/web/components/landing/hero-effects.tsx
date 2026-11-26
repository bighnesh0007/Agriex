"use client";

import { type ComponentType, useEffect, useState } from "react";

type NetworkInformation = { saveData?: boolean; effectiveType?: string };

/**
 * Decorative motion is opt-in by capability. On Data Saver, slow networks, low-core
 * phones or reduced-motion settings we never even download the animation code.
 */
function wantsRichMotion(): boolean {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const conn = (navigator as Navigator & { connection?: NetworkInformation }).connection;
  if (conn?.saveData) return false;
  if (conn?.effectiveType && /2g|3g/.test(conn.effectiveType)) return false;
  if ((navigator.hardwareConcurrency ?? 8) <= 2) return false;
  return true;
}

export function HeroEffects() {
  const [Beams, setBeams] = useState<ComponentType<{ className?: string }> | null>(null);

  useEffect(() => {
    if (!wantsRichMotion()) return;
    let cancelled = false;
    // After first paint and idle, so effects never compete with content for the main thread.
    const load = () =>
      import("@/components/ui/background-beams").then((m) => {
        if (!cancelled) setBeams(() => m.BackgroundBeams);
      });
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 200));
    idle(load);
    return () => {
      cancelled = true;
    };
  }, []);

  return Beams ? <Beams className="opacity-60" /> : null;
}
