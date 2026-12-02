import type { Messages } from "./es";
import { es } from "./es";

// Librería de i18n liviana y tipada, sin dependencias: un diccionario por idioma.
// `es` es la base; las variantes regionales (es-AR, es-VE) se agregan aquí
// cuando hagan falta y, mientras tanto, caen a la base en español.
export type Locale = "es" | "es-AR" | "es-VE";

const locales: Partial<Record<Locale, Messages>> = {
  es,
};

// Devuelve los mensajes del locale pedido. Si aún no tiene traducción propia,
// devuelve la base en español para nunca dejar la app sin textos.
export function getMessages(locale: Locale): Messages {
  return locales[locale] ?? es;
}

// Locale por defecto mientras no exista una preferencia del usuario.
export const currentLocale: Locale = "es";

// Atajo: los textos del locale actual. Los componentes leen de aquí.
export const messages: Messages = getMessages(currentLocale);
