// Getting back to a server that stopped answering, without being asked. An
// unreachable library used to stay "unavailable" until something else
// happened to load it again (the owner, 2026-12-27).
import { useEffect, useRef } from "react";

const RECONNECT_MS = [2000, 4000, 8000, 15000, 30000];

/** How long to wait before try number `tries` (from 0): longer each time, to half a minute. */
export function reconnectDelay(tries) {
  return RECONNECT_MS[Math.min(Math.max(0, tries), RECONNECT_MS.length - 1)];
}

/**
 * While `offline`, calls `attempt` until it resolves true: on a timer, and
 * at once when the page is shown again or the device says it is online. A
 * hidden page does not ask.
 */
export function useReconnect(offline, attempt) {
  const latest = useRef(attempt);
  latest.current = attempt;
  useEffect(() => {
    if (!offline) return undefined;
    let stopped = false;
    let busy = false;
    let tries = 0;
    let timer = 0;
    const later = () => { timer = window.setTimeout(run, reconnectDelay(tries)); tries += 1; };
    async function run() {
      window.clearTimeout(timer);
      if (stopped || busy || document.visibilityState === "hidden") return;
      busy = true;
      const back = await latest.current().catch(() => false);
      busy = false;
      if (!back && !stopped) later();
    }
    const now = () => {
      if (document.visibilityState === "hidden") return;
      tries = 0;
      run();
    };
    document.addEventListener("visibilitychange", now);
    window.addEventListener("online", now);
    later();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", now);
      window.removeEventListener("online", now);
    };
  }, [offline]);
}
