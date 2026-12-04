import { canPerform, type StoreConfiguration } from "@mostrador-libre/core";
import {
  createAuthentication,
  createStoreConfiguration,
  type Database,
  getStoreConfiguration,
  type UserSession,
} from "@mostrador-libre/db";
import { Alert, Button } from "@mostrador-libre/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messages } from "@/i18n";
import { Catalog } from "./catalog/Catalog";
import {
  DailyExchangeRateContext,
  type DailyExchangeRateState,
} from "./exchange-rate/DailyExchangeRate";
import { ExchangeRatePanel } from "./exchange-rate/ExchangeRatePanel";
import { StoreFeaturesProvider } from "./features/StoreFeatures";
import { SaleScreen } from "./sale/SaleScreen";
import { Settings } from "./settings/Settings";
import { CompleteStoreConfiguration, StoreConfigurationContext } from "./store/StoreConfiguration";
import { sampleSale } from "./ticket/sample-sale";
import { TicketPreview } from "./ticket/TicketPreview";
import { UserAccess, UserManagement } from "./users/UserAccess";

export function App({ database }: { database: Database }) {
  const t = messages.showcase;
  const authentication = useMemo(() => createAuthentication(database), [database]);
  const [session, setSession] = useState<UserSession>();
  const [configuration, setConfiguration] = useState<StoreConfiguration>();
  const [configurationLoaded, setConfigurationLoaded] = useState(false);
  const [configurationError, setConfigurationError] = useState(false);
  const [dailyRate, setDailyRate] = useState<DailyExchangeRateState>({
    loading: true,
    error: false,
    current: undefined,
  });
  const configurationGeneration = useRef(0);
  const loadConfiguration = useCallback(() => {
    const request = ++configurationGeneration.current;
    if (!session) return;
    setConfigurationLoaded(false);
    setConfigurationError(false);
    getStoreConfiguration(database).then(
      (value) => {
        if (request === configurationGeneration.current) {
          setConfiguration(value);
          setConfigurationLoaded(true);
        }
      },
      () => {
        if (request === configurationGeneration.current) setConfigurationError(true);
      },
    );
  }, [database, session]);
  useEffect(() => {
    loadConfiguration();
    return () => {
      configurationGeneration.current++;
    };
  }, [loadConfiguration]);
  const [showUsers, setShowUsers] = useState(false);
  const [showSale, setShowSale] = useState(false);
  const [showTicket, setShowTicket] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const demoSale = useMemo(
    () => sampleSale(configuration?.baseCurrency),
    [configuration?.baseCurrency],
  );
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light",
  );

  return (
    <DailyExchangeRateContext value={configuration?.country === "VE" ? dailyRate : undefined}>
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
              {configuration && <h1>{configuration.name}</h1>}
              {configuration?.country === "VE" && (
                <ExchangeRatePanel
                  database={database}
                  configuration={configuration}
                  sticky
                  onStatusChange={setDailyRate}
                />
              )}
              <div className="showcase-button-row mb-6">
                <p>
                  {session.user.name} · {messages.users.roles[session.user.role]}
                </p>
                <Button
                  variant="outline"
                  onClick={() => {
                    authentication.signOut();
                    setSession(undefined);
                    setConfiguration(undefined);
                    setConfigurationLoaded(false);
                    setShowUsers(false);
                    setShowSale(false);
                    setShowTicket(false);
                    setShowSettings(false);
                  }}
                >
                  {messages.users.switchUser}
                </Button>
                {canPerform(session.user, "user.manage") && (
                  <Button
                    variant="outline"
                    aria-pressed={showUsers}
                    onClick={() => {
                      setShowUsers(!showUsers);
                      setShowSettings(false);
                    }}
                  >
                    {showUsers ? messages.catalog.title : messages.users.manage}
                  </Button>
                )}
                {canPerform(session.user, "store.configure") && (
                  <Button
                    variant="outline"
                    aria-pressed={showSettings}
                    onClick={() => {
                      setShowSettings(!showSettings);
                      setShowUsers(false);
                      setShowSale(false);
                      setShowTicket(false);
                    }}
                  >
                    {showSettings ? messages.catalog.title : messages.features.settings}
                  </Button>
                )}
                <Button
                  variant="outline"
                  aria-pressed={showSale}
                  onClick={() => {
                    setShowSale(!showSale);
                    setShowUsers(false);
                    setShowTicket(false);
                    setShowSettings(false);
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
                    setShowSettings(false);
                  }}
                >
                  {showTicket ? messages.catalog.title : messages.ticket.title}
                </Button>
              </div>
              {configurationError ? (
                <>
                  <Alert tone="danger" title={messages.store.errors.load} />
                  <Button onClick={loadConfiguration}>{messages.users.retry}</Button>
                </>
              ) : !configurationLoaded ? (
                <p role="status">{messages.store.loading}</p>
              ) : !configuration ? (
                session.user.role === "owner" ? (
                  <CompleteStoreConfiguration database={database} onComplete={setConfiguration} />
                ) : (
                  <Alert tone="warning" title={messages.store.ownerRequired} />
                )
              ) : (
                <StoreConfigurationContext value={configuration}>
                  <StoreFeaturesProvider database={database} configuration={configuration}>
                    <SaleScreen database={database} active={showSale && !showUsers} />
                    {showUsers && canPerform(session.user, "user.manage") ? (
                      <UserManagement authentication={authentication} session={session} />
                    ) : showSettings && canPerform(session.user, "store.configure") ? (
                      <Settings
                        database={database}
                        configuration={configuration}
                        authorize={() =>
                          authentication.authorize(session, "store.configure").then(() => undefined)
                        }
                        onConfigurationChange={setConfiguration}
                      />
                    ) : showTicket ? (
                      <TicketPreview sale={demoSale} store={{ name: configuration.name }} />
                    ) : (
                      <div hidden={showSale}>
                        {configuration.country === "AR" && (
                          <ExchangeRatePanel database={database} configuration={configuration} />
                        )}
                        <Catalog
                          database={database}
                          authentication={authentication}
                          session={session}
                        />
                      </div>
                    )}
                  </StoreFeaturesProvider>
                </StoreConfigurationContext>
              )}
            </>
          ) : (
            <UserAccess
              authentication={authentication}
              onSignIn={setSession}
              onSetup={async (input, store) => {
                const owner = await authentication.setupOwner(input);
                await createStoreConfiguration(database, store);
                setSession(await authentication.signIn(owner.id, input.pin));
              }}
            />
          )}
        </main>
        <footer className="showcase-footer">
          <p>{t.footer}</p>
          <p>{t.footerDetail}</p>
        </footer>
      </div>
    </DailyExchangeRateContext>
  );
}
