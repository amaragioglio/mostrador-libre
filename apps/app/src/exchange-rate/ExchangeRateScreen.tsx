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

/** Carga la tasa del día y avisa si falta la de hoy. */
export function ExchangeRateScreen({ database }: { database: Database }) {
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
    getExchangeRateForDate(database, from, to, dateKey).then(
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
  }, [database, from, to]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    setSavedRate(undefined);
    try {
      const saved = await saveExchangeRate(database, { from, to, rate, effectiveAt }, CREATED_BY);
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
    <section className="showcase-panel" aria-labelledby="exchange-rate-title">
      <h2 id="exchange-rate-title">{t.title}</h2>
      <p className="showcase-hint">{t.description}</p>

      {vigenteRate !== undefined && !todayLoaded && (
        <Alert tone="warning" title={t.missingTitle}>
          {t.missingBody}
        </Alert>
      )}

      <form onSubmit={handleSubmit} noValidate className="grid gap-6">
        <div className="grid grid-cols-2 gap-3">
          <div className="ml-field">
            <label htmlFor="exchange-rate-from">{t.fromLabel}</label>
            <select
              id="exchange-rate-from"
              value={from}
              onChange={(event) => setFrom(event.target.value as CurrencyCode)}
              className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
            >
              {SUPPORTED_CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
          <div className="ml-field">
            <label htmlFor="exchange-rate-to">{t.toLabel}</label>
            <select
              id="exchange-rate-to"
              value={to}
              onChange={(event) => setTo(event.target.value as CurrencyCode)}
              className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
            >
              {SUPPORTED_CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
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

        <div className="showcase-button-row">
          <Button type="submit">{t.save}</Button>
        </div>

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
        {vigenteRate && !savedRate && (
          <Alert tone="info" title={t.loadedTitle}>
            1 {vigenteRate.from} = {vigenteRate.rate} {vigenteRate.to}
          </Alert>
        )}
      </form>
    </section>
  );
}
