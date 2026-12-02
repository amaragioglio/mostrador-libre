import type { Locale } from "@mostrador-libre/ui";
import { resolveLocale } from "@mostrador-libre/ui";
import type { Messages } from "./es";
import { es } from "./es";

// Textos de la app. La selección de idioma comparte el mecanismo de
// packages/ui (`Locale`, `resolveLocale`), así una variante regional resuelve
// igual en la app y en los componentes compartidos.
export type { Locale };

const locales: Partial<Record<Locale, Messages>> = {
  es,
};

export function getMessages(locale: Locale): Messages {
  return resolveLocale(locales, es, locale);
}

// Locale por defecto mientras no exista una preferencia del usuario.
export const currentLocale: Locale = "es";

// Atajo: los textos del locale actual. Los componentes leen de aquí.
export const messages: Messages = getMessages(currentLocale);
