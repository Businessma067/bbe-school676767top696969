import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Dialog, DialogPortal, DialogTitle, DialogDescription } from "./ui/dialog";
import { Switch } from "./ui/switch";
import { LocalizedLink } from "./LocalizedLink";
import { needsAnswer, onConsentChange, readChoice, saveChoices, type Purpose } from "../lib/consent";
import { getLocaleFromPath, stripLocalePrefix } from "../lib/i18n/locale-path";

const PURPOSES: Purpose[] = ["analytics", "advertising"];
const COPY = {
  en: {
    title: "Your privacy choices", settings: "Cookie settings", reject: "Reject all", accept: "Accept all", save: "Save choices",
    intro: "We count visits without identifying you. If you accept analytics, we also measure clicks. Advertising cookies help us measure signups from our advertising. This helps us improve the site and measure our advertising.",
    necessary: "Necessary", always: "Always on", necessaryText: "Required for security, sign-in, and remembering your choices.",
    analytics: "Analytics, provided by Lovable", analyticsText: "Measure clicks to improve the site.", advertising: "Advertising, provided by Google", advertisingText: "Measure signups, advertising effectiveness, and optimize our advertising.",
    policy: "Privacy Policy", signal: "Your browser's privacy signal applies. Optional tracking is off.",
  },
  de: {
    title: "Ihre Datenschutzauswahl", settings: "Cookie-Einstellungen", reject: "Alle ablehnen", accept: "Alle akzeptieren", save: "Auswahl speichern",
    intro: "Wir zählen Besuche, ohne Sie zu identifizieren. Mit Ihrer Zustimmung zur Analyse messen wir auch Klicks. Werbe-Cookies helfen uns, Registrierungen aus unserer Werbung zu messen. So verbessern wir die Website und messen unsere Werbung.",
    necessary: "Notwendig", always: "Immer aktiv", necessaryText: "Für Sicherheit, Anmeldung und das Speichern Ihrer Auswahl erforderlich.",
    analytics: "Analyse, bereitgestellt von Lovable", analyticsText: "Klicks messen, um die Website zu verbessern.", advertising: "Werbung, bereitgestellt von Google", advertisingText: "Registrierungen und Werbewirkung messen und unsere Werbung optimieren.",
    policy: "Datenschutzerklärung", signal: "Das Datenschutzsignal Ihres Browsers gilt. Optionales Tracking ist deaktiviert.",
  },
  uk: {
    title: "Ваш вибір конфіденційності", settings: "Налаштування cookies", reject: "Відхилити всі", accept: "Прийняти всі", save: "Зберегти вибір",
    intro: "Ми рахуємо відвідування без вашої ідентифікації. Якщо ви дозволите аналітику, ми також вимірюватимемо кліки. Рекламні cookies допомагають вимірювати реєстрації з нашої реклами. Це допомагає покращувати сайт і вимірювати рекламу.",
    necessary: "Необхідні", always: "Завжди активні", necessaryText: "Потрібні для безпеки, входу та збереження вашого вибору.",
    analytics: "Аналітика від Lovable", analyticsText: "Вимірювання кліків для покращення сайту.", advertising: "Реклама від Google", advertisingText: "Вимірювання реєстрацій та ефективності й оптимізація нашої реклами.",
    policy: "Політика конфіденційності", signal: "Діє сигнал конфіденційності вашого браузера. Необов'язкове відстеження вимкнено.",
  },
};

export function CookieConsent() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const copy = COPY[getLocaleFromPath(pathname) ?? "en"];
  const policyPage = stripLocalePrefix(pathname) === "/privacy";
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [advertising, setAdvertising] = useState(false);
  const [privacySignal, setPrivacySignal] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const footerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      setPrivacySignal("globalPrivacyControl" in navigator && navigator.globalPrivacyControl === true);
      setAnalytics(readChoice("analytics") === "granted");
      setAdvertising(readChoice("advertising") === "granted");
      void needsAnswer(PURPOSES).then((needed) => { if (active) setOpen(needed); });
    };
    refresh();
    const unsubscribe = onConsentChange(refresh);
    return () => { active = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    const page = document.getElementById("bbe-page");
    const footer = footerRef.current;
    if (!open || policyPage || !page) return;
    const previous = page.inert;
    page.inert = true;
    if (footer) footer.inert = true;
    return () => { page.inert = previous; if (footer) footer.inert = false; };
  }, [open, policyPage]);

  useEffect(() => {
    const page = document.getElementById("bbe-page");
    const panel = panelRef.current;
    if (!open || !policyPage || !page || !panel) return;
    const previous = page.style.paddingBottom;
    const resize = () => { page.style.paddingBottom = `${panel.getBoundingClientRect().height + 24}px`; };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(panel);
    return () => { observer.disconnect(); page.style.paddingBottom = previous; };
  }, [open, policyPage, settings]);

  const choose = (all?: "granted" | "denied") => {
    saveChoices({ analytics: all ?? (analytics ? "granted" : "denied"), advertising: all ?? (advertising ? "granted" : "denied") });
    setOpen(false);
    setSettings(false);
  };
  const showSettings = () => {
    setAnalytics(readChoice("analytics") === "granted");
    setAdvertising(readChoice("advertising") === "granted");
    setSettings(true);
    setOpen(true);
  };
  const button = "min-h-11 rounded-lg border border-border bg-background px-4 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring";
  const content = <>
    {policyPage ? <h2 id="cookie-title" className="font-display text-xl font-semibold">{settings ? copy.settings : copy.title}</h2> : <DialogTitle className="font-display text-xl">{settings ? copy.settings : copy.title}</DialogTitle>}
    {policyPage ? <p className="text-sm leading-relaxed text-muted-foreground">{copy.intro}</p> : <DialogDescription className="leading-relaxed">{copy.intro}</DialogDescription>}
    {privacySignal && <p className="rounded-lg border border-border p-3 text-sm">{copy.signal}</p>}
    {settings && <div className="divide-y divide-border rounded-lg border border-border px-4">
      <div className="py-4"><div className="flex items-center justify-between gap-3"><span className="text-sm font-semibold">{copy.necessary}</span><span className="shrink-0 text-xs text-muted-foreground">{copy.always}</span></div><p className="mt-1 text-xs leading-relaxed text-muted-foreground">{copy.necessaryText}</p></div>
      {([{ label: copy.analytics, text: copy.analyticsText, value: analytics, set: setAnalytics }, { label: copy.advertising, text: copy.advertisingText, value: advertising, set: setAdvertising }]).map((item) => <div key={item.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-4"><div className="min-w-0"><p className="text-sm font-semibold">{item.label}</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.text}</p></div><Switch aria-label={item.label} checked={item.value} onCheckedChange={item.set} disabled={privacySignal} /></div>)}
    </div>}
    <LocalizedLink to="/privacy" className="w-fit text-sm text-primary underline underline-offset-4">{copy.policy}</LocalizedLink>
    <div className="grid grid-cols-2 gap-3"><button type="button" className={button} onClick={() => choose("denied")}>{copy.reject}</button><button type="button" className={button} onClick={() => choose("granted")}>{copy.accept}</button></div>
    {settings ? <button type="button" className={button} onClick={() => choose()}>{copy.save}</button> : <button type="button" className="min-h-11 text-sm text-muted-foreground underline underline-offset-4" onClick={showSettings}>{copy.settings}</button>}
  </>;

  return <>
    <footer ref={footerRef} className="relative z-50 border-t border-border bg-background px-6 py-4 text-center"><button type="button" className="min-h-11 text-xs text-muted-foreground underline underline-offset-4" onClick={showSettings}>{copy.settings}</button></footer>
    {policyPage ? open && <section ref={panelRef} aria-labelledby="cookie-title" className="fixed inset-x-0 bottom-0 z-[100] mx-auto grid max-h-[70dvh] max-w-xl gap-4 overflow-y-auto rounded-t-xl border border-border bg-card p-5 shadow-xl sm:p-6">{content}</section> : <Dialog open={open} onOpenChange={(value) => { if (value) setOpen(true); }}><DialogPortal><DialogPrimitive.Overlay className="fixed inset-0 z-[100] bg-foreground/50" /><DialogPrimitive.Content onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()} className="fixed left-1/2 top-1/2 z-[101] grid max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-xl border border-border bg-card p-5 shadow-xl sm:p-7">{content}</DialogPrimitive.Content></DialogPortal></Dialog>}
  </>;
}
