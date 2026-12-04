import type { SavedExchangeRate } from "@mostrador-libre/db";
import { Alert } from "@mostrador-libre/ui";
import { createContext } from "react";
import { messages } from "@/i18n";
import { isToday } from "./exchange-rate-form";

export interface DailyExchangeRateState {
  loading: boolean;
  error: boolean;
  current: SavedExchangeRate | undefined;
}

/** Los diálogos comparten la misma tasa que el encabezado, sin otra lectura. */
export const DailyExchangeRateContext = createContext<DailyExchangeRateState | undefined>(
  undefined,
);

export function DailyExchangeRateNotice({ state }: { state: DailyExchangeRateState }) {
  const t = messages.exchangeRate;
  if (state.loading) return <p role="status">{t.loading}</p>;
  if (state.error) return <Alert tone="danger" title={t.errors.load} />;
  if (!state.current || !isToday(state.current.exchangeRate.effectiveAt)) {
    return <Alert tone="warning" title={t.notLoaded} />;
  }
  const rate = state.current.exchangeRate;
  return (
    <Alert tone="success" title={t.current}>
      <p>
        1 {rate.from} = {rate.rate} {rate.to}
      </p>
    </Alert>
  );
}
