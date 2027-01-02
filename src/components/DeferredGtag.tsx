import { useEffect } from "react";
import { permitsOrdinaryAds, updateGoogleAdConsent } from "../lib/ad-consent";
import { onConsentChange } from "../lib/consent";

/** Google Ads conversion / remarketing tag (gtag.js). */
const GOOGLE_ADS_ID = "AW-18483566972";

/** Load gtag now; resolves once the script loaded (or failed / timed out). */
export async function loadGtagNow(maxWaitMs = 2500): Promise<void> {
  if (typeof document === "undefined") return;
  if (!(await permitsOrdinaryAds())) return;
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
        function gtag() {
          w.dataLayer?.push(arguments);
        };
      updateGoogleAdConsent("granted");
      w.gtag("set", "developer_id.dZjgwMW", true);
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
    const unsubscribe = onConsentChange(() => {
      if (!cancelled) void loadGtagNow();
    });

    if (window.location.pathname.replace(/^\/(de|uk)(?=\/)/, "").startsWith("/signup-complete")) {
      void loadGtagNow();
      return unsubscribe;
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
      unsubscribe();
      if (idleId !== undefined && "cancelIdleCallback" in window) {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    };
  }, []);

  return null;
}

/** Signup conversion action (Google Ads "Sign-up", page-load event). */
const SIGNUP_SEND_TO = "AW-18483566972/i-5SCKuWxZQdEPyy0-1E";

/**
 * Explicitly report one signup conversion (once per page load). Resolves when
 * Google acknowledges the hit or after maxWaitMs, so navigation is never trapped.
 */
export function reportSignupConversion(maxWaitMs = 2500): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  const w = window as Window & {
    __bbeSignupConversion?: Promise<void>;
    gtag?: (...args: unknown[]) => void;
  };
  if (!w.__bbeSignupConversion) {
    // Cache blocked outcomes too: later consent must not replay an old signup.
    w.__bbeSignupConversion = (async () => {
      if (!(await permitsOrdinaryAds())) return;
      await loadGtagNow(maxWaitMs);
      // A visitor may withdraw permission while the script is still loading.
      if (!(await permitsOrdinaryAds())) return;
      await new Promise<void>((resolve) => {
          const done = setTimeout(resolve, maxWaitMs);
          w.gtag?.("event", "conversion", {
            send_to: SIGNUP_SEND_TO,
            event_callback: () => {
              clearTimeout(done);
              resolve();
            },
          });
        });
    })();
  }
  return w.__bbeSignupConversion;
}
