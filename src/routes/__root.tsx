import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { HashScrollOnLoad } from "../components/HashScrollOnLoad";
import { PracticeCaseProvider } from "../lib/practice-case-context";
import { LanguageProvider, useLanguage } from "../lib/i18n/context";
import { PageLangContext } from "../lib/i18n/jsx/render-text";
import { THEME_INIT_SCRIPT } from "../lib/theme";
import { LocaleSync } from "../components/LocaleSync";
import { DeferredChrome, lazyNamed } from "../components/DeferredChrome";
import { DeferredGtag } from "../components/DeferredGtag";
import { CookieConsent } from "../components/CookieConsent";
import { CONSENT_DEFAULTS_SCRIPT } from "../lib/consent-bootstrap";
import { DEFAULT_SOCIAL_IMAGE } from "@/lib/seo/social-image";
import { getLocaleFromPath, isStudyContentPath } from "@/lib/i18n/locale-path";

const FloatingAssistant = lazyNamed(
  () => import("../components/FloatingAssistant"),
  "FloatingAssistant",
);
const SupportChat = lazyNamed(() => import("../components/SupportChat"), "SupportChat");
const NewsFreshToast = lazyNamed(
  () => import("../components/NewsFreshToast"),
  "NewsFreshToast",
);
const PageTranslator = lazyNamed(
  () => import("../components/PageTranslator"),
  "PageTranslator",
);
const SignupBite = lazyNamed(() => import("../components/SignupBite"), "SignupBite");
const CourseCallDock = lazyNamed(
  () => import("../components/CourseCallCalendar"),
  "CourseCallDock",
);
const IntroSplash = lazyNamed(() => import("../components/IntroSplash"), "IntroSplash");
const ActivityTracker = lazyNamed(
  () => import("../components/ActivityTracker"),
  "ActivityTracker",
);
const AuthReturnRedirect = lazyNamed(
  () => import("../components/AuthReturnRedirect"),
  "AuthReturnRedirect",
);
const Breadcrumbs = lazyNamed(() => import("../components/Breadcrumbs"), "Breadcrumbs");

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      // Allow Monobank's embedded checkout to use Payment Request / wallets.
      { httpEquiv: "Permissions-Policy", content: "payment=*, publickey-credentials-get=*" },
      { title: "BBE School | WU Vienna BBE Exam Prep" },
      { name: "description", content: "Interactive exam simulator for WU Vienna BBE selection. Practice under real time constraints, master the scoring logic, and track your progress." },
      { name: "author", content: "BBE School" },
      { name: "google-site-verification", content: "3lPV7T3noTUbd1bD7X-m8CUYNLhXWe6LTqY2HV7YBQo" },
      { name: "google-site-verification", content: "OSIK7qys7Gw33QjImit8Uj1mt-nhLXHAx3HPFS9GjAU" },
      { property: "og:title", content: "BBE School | WU Vienna BBE Exam Prep" },
      { property: "og:description", content: "Interactive exam simulator for WU Vienna BBE selection. Practice under real time constraints, master the scoring logic, and track your progress." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@BBESchool" },
      { name: "twitter:title", content: "BBE School | WU Vienna BBE Exam Prep" },
      { name: "twitter:description", content: "Interactive exam simulator for WU Vienna BBE selection. Practice under real time constraints, master the scoring logic, and track your progress." },
      { property: "og:image", content: DEFAULT_SOCIAL_IMAGE },
      { name: "twitter:image", content: DEFAULT_SOCIAL_IMAGE },
      { property: "og:site_name", content: "BBE School" },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico?v=7", sizes: "any" },
      { rel: "icon", type: "image/png", sizes: "16x16", href: "/favicon-16.png?v=7" },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32.png?v=7" },
      { rel: "icon", type: "image/png", sizes: "48x48", href: "/favicon-48.png?v=7" },
      { rel: "icon", type: "image/png", sizes: "192x192", href: "/favicon.png?v=7" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png?v=7" },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        // Institutional serif for headlines + Inter for UI chrome/data.
        // Weight-subsetted via the CSS2 API (400/500/600/700); avoid unicode-range
        // subsets here so Lovable preview / Cyrillic / DE copy keep working.
        href: "https://fonts.googleapis.com/css2?family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;0,8..60,700;1,8..60,400&family=Inter:wght@400;500;600;700&display=swap",
      },

    ],
    scripts: [
      { children: CONSENT_DEFAULTS_SCRIPT },
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "BBE School",
          url: "https://bbe-school.com",
          logo: {
            "@type": "ImageObject",
            url: "https://bbe-school.com/logo.png",
            width: 1024,
            height: 1024,
          },
          image: DEFAULT_SOCIAL_IMAGE,
          description:
            "Interactive exam simulator and preparation course for the WU Vienna BBE entrance exam.",
          sameAs: ["https://twitter.com/BBESchool", "https://x.com/BBESchool"],
        }),
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  // LanguageProvider only sets documentElement.lang after mount; crawlers read the SSR value.
  const htmlLang = useRouterState({
    select: (s) => getLocaleFromPath(s.location.pathname) ?? "en",
  });
  return (
    <html lang={htmlLang} suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <div id="bbe-page">{children}</div>
        <CookieConsent />
        <Scripts />
      </body>
    </html>
  );
}

/** Same effective language PageTranslator uses: study surfaces stay English. */
function PageLangProvider({ children }: { children: ReactNode }) {
  const { lang } = useLanguage();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const pageLang = isStudyContentPath(pathname) ? "en" : lang;
  return <PageLangContext.Provider value={pageLang}>{children}</PageLangContext.Provider>;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const urlLang = useRouterState({
    select: (s) => getLocaleFromPath(s.location.pathname) ?? "en",
  });

  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider initialLang={urlLang}>
        <PageLangProvider>
          <PracticeCaseProvider>
            <LocaleSync />
            {/* Translator after idle: EN routes never set data-i18n-pending; DE/UK still warm post-paint. */}
            <DeferredChrome delayMs={urlLang === "en" ? 800 : 400}>
              <PageTranslator />
            </DeferredChrome>
            <HashScrollOnLoad />
            {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
            <Outlet />
            <DeferredChrome>
              <DeferredGtag />
              <IntroSplash />
              <ActivityTracker />
              <AuthReturnRedirect />
              <Breadcrumbs />
              <CourseCallDock />
              <SignupBite />
              <NewsFreshToast />
              <FloatingAssistant />
              <SupportChat />
            </DeferredChrome>
          </PracticeCaseProvider>
        </PageLangProvider>
      </LanguageProvider>
    </QueryClientProvider>
  );
}
