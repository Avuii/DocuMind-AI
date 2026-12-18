import { Outlet, NavLink, useLocation } from "react-router";
import { useEffect, useState } from "react";
import { Brain, Files, LayoutDashboard, Settings, Upload } from "lucide-react";
import { api, ApiError, sessionExpiredEvent } from "../data/documents";
import { AccountForm } from "./AccountForm";
import type { Account } from "./AccountForm";
import { Button } from "./ui/button";
import { LanguageContext, translate } from "../data/preferences";
import type { Language } from "../data/preferences";
import { demoMode } from "../demo/mode";

const navigation = [
  { to: "/", label: "Dashboard", Icon: LayoutDashboard },
  { to: "/documents", label: "Documents", Icon: Files },
  { to: "/exports", label: "Exports", Icon: Upload },
  { to: "/settings", label: "Settings", Icon: Settings },
];

export type AccountContext = { account: Account; onSignedOut: () => void; onAccountChanged: (account: Account) => void };

export function RootLayout() {
  const { pathname, hash } = useLocation();
  const [account, setAccount] = useState<Account | null>();
  const [sessionError, setSessionError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const languageKey = demoMode ? "documind.demo.language" : "documind.language";
  const [deviceLanguage, setDeviceLanguage] = useState<Language>(() =>
    localStorage.getItem(languageKey) === "pl" ? "pl" : "en"
  );
  const language = account?.language ?? deviceLanguage;
  const t = (text: string) => translate(language, text);

  useEffect(() => {
    document.documentElement.lang = language;
    localStorage.setItem(languageKey, language);
    setDeviceLanguage(language);
  }, [language]);

  useEffect(() => {
    const controller = new AbortController();
    const expire = () => setAccount(null);
    window.addEventListener(sessionExpiredEvent, expire);
    api<Account>("/api/auth/session", { signal: controller.signal }).then(setAccount).catch((error) => {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) setAccount(null);
      else setSessionError("Could not check your session. Check that the local API is running.");
    });
    return () => {
      controller.abort();
      window.removeEventListener(sessionExpiredEvent, expire);
    };
  }, [attempt]);

  useEffect(() => {
    if (!hash && window.matchMedia("(width < 48rem)").matches) window.scrollTo(0, 0);
  }, [pathname, hash]);

  if (account === null) return <LanguageContext.Provider value={language}>
    <AccountForm onSignedIn={setAccount} />
  </LanguageContext.Provider>;
  if (!account) return (
    <main className="p-8 space-y-3">
      <p role={sessionError ? "alert" : "status"}>{t(sessionError || "Checking your session…")}</p>
      {sessionError && <Button onClick={() => { setSessionError(""); setAttempt(attempt + 1); }}>{t("Retry")}</Button>}
    </main>
  );

  return (
    <LanguageContext.Provider value={language}>
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-slate-50">
      {/* Top Navigation */}
      <header className="md:sticky md:top-0 md:z-50 backdrop-blur-xl bg-white/80 border-b border-slate-200/60 shadow-sm">
        <div className="max-w-[1600px] mx-auto px-4 md:px-8">
          <div className="flex flex-wrap items-center justify-between gap-2 py-2 min-h-14 md:min-h-16">
            {/* Logo */}
            <NavLink to="/" className="flex items-center gap-2.5 group">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-blue-700 flex items-center justify-center shadow-sm group-hover:shadow-md transition-shadow">
                <Brain className="w-5 h-5 text-white" />
              </div>
              <span className="text-lg font-semibold text-slate-900 tracking-tight">
                DocuMind-AI
              </span>
            </NavLink>

            <nav aria-label={t("Main navigation")} className="hidden flex-wrap items-center gap-1 md:flex">
              {navigation.map(({ to, label }) => (
                <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) =>
                  `px-4 py-2 rounded-lg transition-all ${isActive
                    ? "bg-slate-100 text-slate-900 font-medium"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"}`
                }>
                  {t(label)}
                </NavLink>
              ))}
            </nav>
          </div>
        </div>
      </header>
      {demoMode && <aside className="border-b border-blue-100 bg-blue-50 px-4 py-2 md:px-6 text-center text-sm text-blue-950">
        <strong>{t("Interactive demo")}</strong> · {t("Files stay in this browser. OCR and registry results use synthetic examples.")}
      </aside>}

      {/* Main Content */}
      <main className="max-md:pb-[calc(4.25rem+env(safe-area-inset-bottom))]">
        <Outlet context={{ account, onSignedOut: () => setAccount(null), onAccountChanged: setAccount } satisfies AccountContext} />
      </main>
      <nav aria-label={t("Main navigation")}
        className="mobile-navigation fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white md:hidden">
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1 px-2 py-1">
          {navigation.map(({ to, label, Icon }) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) =>
              `flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-center text-xs leading-tight ${isActive
                ? "bg-blue-50 font-semibold text-blue-800"
                : "font-medium text-slate-600 hover:bg-slate-50"}`
            }>
              <Icon aria-hidden="true" className="size-5" />
              {t(label)}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
    </LanguageContext.Provider>
  );
}
