import type { Messages } from "./es";
import { es } from "./es";
import type { Locale } from "./locale";
import { resolveLocale } from "./locale";

const locales: Partial<Record<Locale, Messages>> = {
  es,
};

export function getMessages(locale: Locale): Messages {
  return resolveLocale(locales, es, locale);
}

// Textos de packages/ui. Los componentes leen de aquí.
export const messages: Messages = getMessages("es");
