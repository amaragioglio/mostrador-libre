import {
  currencyCodeSchema,
  type StoreConfiguration,
  SUPPORTED_CURRENCIES,
} from "@mostrador-libre/core";
import {
  type Database,
  getExchangeRateForDate,
  type SavedExchangeRate,
  saveExchangeRate,
} from "@mostrador-libre/db";
import { Alert, Button, Field } from "@mostrador-libre/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { messages } from "@/i18n";
import { DailyExchangeRateNotice, type DailyExchangeRateState } from "./DailyExchangeRate";
import {
  defaultFrom,
  defaultTo,
  type ExchangeRateFormErrors,
  validateExchangeRateForm,
} from "./exchange-rate-form";

interface ExchangeRatePanelProps {
  database: Database;
  configuration?: StoreConfiguration;
  sticky?: boolean;
  onStatusChange?(state: DailyExchangeRateState): void;
}

export function ExchangeRatePanel({
  database,
  configuration,
  sticky = false,
  onStatusChange,
}: ExchangeRatePanelProps) {
  const t = messages.exchangeRate;
  const [from, setFrom] = useState(
    configuration?.secondaryCurrency ? configuration.baseCurrency : defaultFrom,
  );
  const [to, setTo] = useState(
    configuration?.secondaryCurrency ??
      (configuration?.baseCurrency && configuration.baseCurrency !== defaultFrom
        ? configuration.baseCurrency
        : defaultTo),
  );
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
    const timer = window.setInterval(load, 60_000);
    window.addEventListener("focus", load);
    return () => {
      latest.current++;
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [load]);

  useEffect(() => {
    onStatusChange?.({ loading, error: loadError, current });
  }, [loading, loadError, current, onStatusChange]);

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
    <section
      className={sticky ? "showcase-panel store-rate-sticky" : "showcase-panel"}
      aria-labelledby="exchange-rate-title"
    >
      <h2 id="exchange-rate-title">{t.title}</h2>
      {!sticky && <p className="showcase-description">{t.description}</p>}
      {feedback && !sticky && <Alert tone="success" title={feedback} />}
      {saveError && <Alert tone="danger" title={saveError} />}
      <DailyExchangeRateNotice state={{ loading, error: loadError, current }} />
      {loadError && (
        <Button variant="outline" onClick={load}>
          {t.retry}
        </Button>
      )}
      <details open={sticky ? undefined : true}>
        <summary>{messages.store.configureRate}</summary>
        <div className="grid gap-6">
          <div className="grid grid-cols-2 gap-4">
            <div className="ml-field">
              <label htmlFor="exchange-rate-from">{t.from}</label>
              <select
                id="exchange-rate-from"
                value={from}
                onChange={(event) => setFrom(currencyCodeSchema.parse(event.target.value))}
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
                onChange={(event) => setTo(currencyCodeSchema.parse(event.target.value))}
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
      </details>
    </section>
  );
}
