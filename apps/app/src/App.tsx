import type { Database } from "@mostrador-libre/db";
import { Button } from "@mostrador-libre/ui";
import { useState } from "react";
import { messages } from "@/i18n";
import { Catalog } from "./catalog/Catalog";
import { ExchangeRateScreen } from "./exchange-rate/ExchangeRateScreen";

export function App({ database }: { database: Database }) {
  const t = messages.showcase;
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light",
  );

  return (
    <div className={`showcase ${theme}`}>
      <header className="showcase-header">
        <div className="showcase-brand">
          <span className="showcase-logo" aria-hidden="true">
            {t.brandMark}
          </span>
          <span>{t.brand}</span>
        </div>
        <Button
          variant="outline"
          aria-label={t.theme}
          aria-pressed={theme === "dark"}
          onClick={() => setTheme(theme === "light" ? "dark" : "light")}
        >
          <span aria-hidden="true">{theme === "light" ? "◐" : "☀"}</span>
          {theme === "light" ? t.dark : t.light}
        </Button>
      </header>
      <main className="showcase-main">
        <Catalog database={database} />
        <ExchangeRateScreen database={database} />
      </main>
      <footer className="showcase-footer">
        <p>{t.footer}</p>
        <p>{t.footerDetail}</p>
      </footer>
    </div>
  );
}
