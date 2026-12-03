import { SUPPORTED_CURRENCIES } from "@mostrador-libre/core";
import {
  type Database,
  getExchangeRateForDate,
  type SavedExchangeRate,
  saveExchangeRate,
} from "@mostrador-libre/db";
import { Alert, Button, Field } from "@mostrador-libre/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { messages } from "@/i18n";
import {
  defaultFrom,
  defaultTo,
  type ExchangeRateFormErrors,
  isToday,
  validateExchangeRateForm,
} from "./exchange-rate-form";

interface ExchangeRatePanelProps {
  database: Database;
}

export function ExchangeRatePanel({ database }: ExchangeRatePanelProps) {
  const t = messages.exchangeRate;
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [rate, setRate] = useState("");
  const [current, setCurrent] = useState<SavedExchangeRate>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [feedback, setFeedback] = useState<string>();
  const [saveError, setSaveError] = useState<string>();
  const [errors, setErrors] = useState<ExchangeRateFormErrors>({});
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const latest = useRef(0);

  const load = useCallback(() => {
    const request = ++latest.current;
    setLoadError(false);
    setLoading(true);
    getExchangeRateForDate(database, from, to, new Date()).then(
      (rate) => {
        if (request === latest.current) {
          setCurrent(rate);
          setLoading(false);
        }
      },
      () => {
        if (request === latest.current) {
          setLoadError(true);
          setLoading(false);
        }
      },
    );
  }, [database, from, to]);

  useEffect(() => {
    load();
    return () => {
      latest.current++;
    };
  }, [load]);

  const todayLoaded = current ? isToday(current.exchangeRate.effectiveAt) : false;

  async function save() {
    if (locked.current) return;
    const result = validateExchangeRateForm({ from, to, rate });
    if (!result.data) {
      setErrors(result.errors);
      setFeedback(undefined);
      return;
    }
    locked.current = true;
    setPending(true);
    setErrors({});
    setFeedback(undefined);
    setSaveError(undefined);
    try {
      await saveExchangeRate(database, result.data);
      setRate("");
      setFeedback(t.saved);
      load();
    } catch {
      setSaveError(t.errors.save);
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  return (
    <section className="showcase-panel" aria-labelledby="exchange-rate-title">
      <h2 id="exchange-rate-title">{t.title}</h2>
      <p className="showcase-description">{t.description}</p>
      {feedback && <Alert tone="success" title={feedback} />}
      {saveError && <Alert tone="danger" title={saveError} />}
      {loading ? (
        <p role="status">{t.loading}</p>
      ) : loadError ? (
        <>
          <Alert tone="danger" title={t.errors.load} />
          <Button variant="outline" onClick={load}>
            {t.retry}
          </Button>
        </>
      ) : todayLoaded && current ? (
        <Alert tone="success" title={t.current}>
          <p>
            1 {current.exchangeRate.from} = {current.exchangeRate.rate} {current.exchangeRate.to}
          </p>
        </Alert>
      ) : (
        <Alert tone="warning" title={t.notLoaded} />
      )}
      <div className="grid gap-6">
        <div className="grid grid-cols-2 gap-4">
          <div className="ml-field">
            <label htmlFor="exchange-rate-from">{t.from}</label>
            <select
              id="exchange-rate-from"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
            >
              {SUPPORTED_CURRENCIES.map((currency) => (
                <option key={currency} value={currency}>
                  {currency}
                </option>
              ))}
            </select>
          </div>
          <div className="ml-field">
            <label htmlFor="exchange-rate-to">{t.to}</label>
            <select
              id="exchange-rate-to"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="min-h-14 rounded-sm border border-input bg-background p-3 text-foreground"
            >
              {SUPPORTED_CURRENCIES.map((currency) => (
                <option key={currency} value={currency}>
                  {currency}
                </option>
              ))}
            </select>
          </div>
        </div>
        <Field
          label={t.rate}
          hint={t.rateHint}
          inputMode="decimal"
          value={rate}
          onChange={(event) => setRate(event.target.value)}
          error={errors.rate ?? ""}
        />
        <div className="showcase-button-row">
          <Button type="button" disabled={pending} onClick={save}>
            {pending ? t.saving : t.save}
          </Button>
        </div>
      </div>
    </section>
  );
}
