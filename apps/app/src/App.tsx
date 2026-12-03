import { canPerform } from "@mostrador-libre/core";
import { createAuthentication, type Database, type UserSession } from "@mostrador-libre/db";
import { Button } from "@mostrador-libre/ui";
import { useMemo, useState } from "react";
import { messages } from "@/i18n";
import { Catalog } from "./catalog/Catalog";
import { ExchangeRatePanel } from "./exchange-rate/ExchangeRatePanel";
import { SaleScreen } from "./sale/SaleScreen";
import { sampleSale, sampleStore } from "./ticket/sample-sale";
import { TicketPreview } from "./ticket/TicketPreview";
import { UserAccess, UserManagement } from "./users/UserAccess";

export function App({ database }: { database: Database }) {
  const t = messages.showcase;
  const authentication = useMemo(() => createAuthentication(database), [database]);
  const [session, setSession] = useState<UserSession>();
  const [showUsers, setShowUsers] = useState(false);
  const [showSale, setShowSale] = useState(false);
  const [showTicket, setShowTicket] = useState(false);
  const demoSale = useMemo(() => sampleSale(), []);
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
        {session ? (
          <>
            <div className="showcase-button-row mb-6">
              <p>
                {session.user.name} · {messages.users.roles[session.user.role]}
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  authentication.signOut();
                  setSession(undefined);
                  setShowUsers(false);
                  setShowSale(false);
                }}
              >
                {messages.users.switchUser}
              </Button>
              {canPerform(session.user, "user.manage") && (
                <Button
                  variant="outline"
                  aria-pressed={showUsers}
                  onClick={() => setShowUsers(!showUsers)}
                >
                  {showUsers ? messages.catalog.title : messages.users.manage}
                </Button>
              )}
              <Button
                variant="outline"
                aria-pressed={showSale}
                onClick={() => {
                  setShowSale(!showSale);
                  setShowUsers(false);
                  setShowTicket(false);
                }}
              >
                {showSale ? messages.catalog.title : messages.sale.title}
              </Button>
              <Button
                variant="outline"
                aria-pressed={showTicket}
                onClick={() => {
                  setShowTicket(!showTicket);
                  setShowSale(false);
                }}
              >
                {showTicket ? messages.catalog.title : messages.ticket.title}
              </Button>
            </div>
            <SaleScreen database={database} active={showSale && !showUsers} />
            {showUsers && canPerform(session.user, "user.manage") ? (
              <UserManagement authentication={authentication} session={session} />
            ) : showTicket ? (
              <TicketPreview sale={demoSale} store={sampleStore} />
            ) : (
              <div hidden={showSale}>
                <ExchangeRatePanel database={database} />
                <Catalog database={database} authentication={authentication} session={session} />
              </div>
            )}
          </>
        ) : (
          <UserAccess authentication={authentication} onSignIn={setSession} />
        )}
      </main>
      <footer className="showcase-footer">
        <p>{t.footer}</p>
        <p>{t.footerDetail}</p>
      </footer>
    </div>
  );
}
