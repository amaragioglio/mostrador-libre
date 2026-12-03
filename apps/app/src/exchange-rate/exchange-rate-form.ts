import {
  currencyCodeSchema,
  type ExchangeRate,
  type ExchangeRateInput,
  exchangeRateSchema,
} from "@mostrador-libre/core";
import { messages } from "@/i18n";

// Por defecto, el par más común: dólar a bolívar (la tasa del BCV del issue).
export const defaultFrom = "USD";
export const defaultTo = "VES";

export interface ExchangeRateFormValues {
  from: string;
  to: string;
  rate: string;
}

export type ExchangeRateFormErrors = Partial<Record<keyof ExchangeRateFormValues, string>>;

/** Día de hoy en el calendario local (`YYYY-MM-DD`), no en UTC. */
export function todayIsoDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isToday(effectiveAt: string, now: Date = new Date()): boolean {
  return effectiveAt.slice(0, 10) === todayIsoDate(now);
}

/**
 * Adapta el formulario a `exchangeRateSchema`, sin duplicar reglas de negocio.
 * La tasa entra como texto y `core` la valida y normaliza.
 */
export function validateExchangeRateForm(
  values: ExchangeRateFormValues,
): { data: ExchangeRateInput; errors?: never } | { data?: never; errors: ExchangeRateFormErrors } {
  const t = messages.exchangeRate.errors;
  const errors: ExchangeRateFormErrors = {};

  const from = currencyCodeSchema.safeParse(values.from);
  const to = currencyCodeSchema.safeParse(values.to);
  if (!from.success) errors.from = t.currency;
  if (!to.success) errors.to = t.currency;
  if (from.success && to.success && from.data === to.data) errors.to = t.sameCurrency;

  let rate: ExchangeRate | undefined;
  if (from.success && to.success && from.data !== to.data) {
    const parsed = exchangeRateSchema.safeParse({
      from: from.data,
      to: to.data,
      rate: values.rate,
      effectiveAt: todayIsoDate(),
    });
    if (parsed.success) rate = parsed.data;
    else errors.rate = t.rate;
  }

  if (Object.keys(errors).length > 0) return { errors };
  if (!rate) return { errors: { rate: t.rate } };
  return {
    data: { from: rate.from, to: rate.to, rate: rate.rate, effectiveAt: todayIsoDate() },
  };
}
