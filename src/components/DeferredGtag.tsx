import { useEffect } from "react";

/** Google Ads conversion / remarketing tag (gtag.js). */
const GOOGLE_ADS_ID = "AW-18483566972";

/**
 * Load gtag after idle so it stays off the critical path.
 * Still configures the Ads ID for conversion / remarketing measurement.
 */
/** Load gtag now; resolves once the script loaded (or failed / timed out). */
export function loadGtagNow(maxWaitMs = 2500): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  const w = window as Window & { __bbeGtagReady?: Promise<void> };
  if (!w.__bbeGtagReady) w.__bbeGtagReady = injectGtag();
  return Promise.race([
    w.__bbeGtagReady,
    new Promise<void>((r) => setTimeout(r, maxWaitMs)),
  ]);
}

function injectGtag(): Promise<void> {
  return new Promise<void>((resolve) => {
      const w = window as Window & {
        dataLayer?: unknown[];
        gtag?: (...args: unknown[]) => void;
      };
      w.dataLayer = w.dataLayer || [];
      w.gtag =
        w.gtag ||
        function gtag(...args: unknown[]) {
          w.dataLayer!.push(args);
        };
      w.gtag("js", new Date());
      w.gtag("config", GOOGLE_ADS_ID);

      const script = document.createElement("script");
      script.id = "bbe-gtag-js";
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ADS_ID}`;
      // Give the tag a moment after load to send the page_view hit.
      script.onload = () => setTimeout(resolve, 400);
      script.onerror = () => resolve();
      document.head.appendChild(script);
  });
}

export function DeferredGtag() {
  useEffect(() => {
    let cancelled = false;
    let idleId: number | undefined;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    if (window.location.pathname.replace(/^\/(de|uk)(?=\/)/, "").startsWith("/signup-complete")) {
      void loadGtagNow();
      return;
    }

    const load = () => {
      if (cancelled || typeof document === "undefined") return;
      void loadGtagNow();
    };

    if ("requestIdleCallback" in window) {
      idleId = window.requestIdleCallback(() => load(), { timeout: 2500 });
    } else {
      timeoutId = setTimeout(load, 1200);
    }

    return () => {
      cancelled = true;
      if (idleId !== undefined && "cancelIdleCallback" in window) {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    };
  }, []);

  return null;
}
