import { useEffect, useState } from "react";

const QUERY = "(min-width: 1024px)";
const canMatch = () => typeof window !== "undefined" && typeof window.matchMedia === "function";

/** Tailwind lg breakpoint: the width at which the scenario library shows its left sidebar. */
export function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(() => (canMatch() ? window.matchMedia(QUERY).matches : true));
  useEffect(() => {
    if (!canMatch()) return;
    const mq = window.matchMedia(QUERY);
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);
  return isDesktop;
}
