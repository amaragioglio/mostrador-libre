import { type CurrencyCode, type ExchangeRate, SUPPORTED_CURRENCIES } from "@mostrador-libre/core";
import { type Database, getExchangeRateForDate, saveExchangeRate } from "@mostrador-libre/db";
import { Alert, Button, Field } from "@mostrador-libre/ui";
import { type FormEvent, useEffect, useState } from "react";
import { messages } from "@/i18n";
import { localDateKey } from "@/lib/date";

const DEFAULT_FROM: CurrencyCode = "USD";
const DEFAULT_TO: CurrencyCode = "VES";
// Fase-1: todavía no hay usuarios, así que se anota un operador genérico.
const CREATED_BY = "operador";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Pantalla para cargar la tasa del día y avisar si falta la de hoy. */
export function ExchangeRateScreen({ db }: { db: Database }) {
  const t = messages.exchangeRate;
  const [from, setFrom] = useState<CurrencyCode>(DEFAULT_FROM);
  const [to, setTo] = useState<CurrencyCode>(DEFAULT_TO);
  const [rate, setRate] = useState("");
  const [effectiveAt, setEffectiveAt] = useState(() => localDateKey(new Date()));
  const [error, setError] = useState<string | undefined>();
  const [savedRate, setSavedRate] = useState<ExchangeRate | undefined>();
  const [vigenteRate, setVigenteRate] = useState<ExchangeRate | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    const dateKey = localDateKey(new Date());
    getExchangeRateForDate(db, from, to, dateKey).then(
      (found) => {
        if (!cancelled) setVigenteRate(found ?? null);
      },
      () => {
        if (!cancelled) setVigenteRate(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [db, from, to]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    setSavedRate(undefined);
    try {
      const saved = await saveExchangeRate(db, { from, to, rate, effectiveAt }, CREATED_BY);
      setSavedRate(saved);
      setVigenteRate(saved);
      setRate("");
    } catch (caught) {
      setError(messageOf(caught));
    }
  }

  const todayKey = localDateKey(new Date());
  // La tasa vigente puede ser de un día anterior: igual avisamos que falta la de hoy.
  const todayLoaded = vigenteRate != null && vigenteRate.effectiveAt.slice(0, 10) === todayKey;

  return (
    <main className="flex min-h-screen flex-col items-center gap-6 bg-background p-6 text-foreground">
      <div className="w-full max-w-md space-y-4">
        <header className="space-y-2">
          <h1 className="text-2xl font-bold">{t.title}</h1>
          <p className="text-muted-foreground">{t.description}</p>
        </header>

        {vigenteRate !== undefined && !todayLoaded && (
          <Alert tone="warning" title={t.missingTitle}>
            {t.missingBody}
          </Alert>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 rounded-lg border p-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted-foreground">{t.fromLabel}</span>
              <select
                value={from}
                onChange={(event) => setFrom(event.target.value as CurrencyCode)}
                className="rounded-md border bg-background px-3 py-2"
              >
                {SUPPORTED_CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted-foreground">{t.toLabel}</span>
              <select
                value={to}
                onChange={(event) => setTo(event.target.value as CurrencyCode)}
                className="rounded-md border bg-background px-3 py-2"
              >
                {SUPPORTED_CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <Field
            label={t.rateLabel}
            placeholder={t.ratePlaceholder}
            hint={t.rateHint}
            inputMode="decimal"
            value={rate}
            onChange={(event) => setRate(event.target.value)}
          />

          <Field
            label={t.dateLabel}
            hint={t.dateHint}
            type="date"
            value={effectiveAt}
            onChange={(event) => setEffectiveAt(event.target.value)}
          />

          <Button type="submit">{t.save}</Button>

          {error && (
            <Alert tone="danger" title={t.errorTitle}>
              {error}
            </Alert>
          )}
          {savedRate && (
            <Alert tone="success" title={t.savedTitle}>
              1 {savedRate.from} = {savedRate.rate} {savedRate.to}
            </Alert>
          )}
        </form>

        {vigenteRate && !savedRate && (
          <Alert tone="info" title={t.loadedTitle}>
            1 {vigenteRate.from} = {vigenteRate.rate} {vigenteRate.to}
          </Alert>
        )}
      </div>
    </main>
  );
}
