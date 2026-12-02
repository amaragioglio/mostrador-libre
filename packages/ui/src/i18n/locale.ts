// Mecanismo único de traducciones para toda la interfaz: lo comparten
// `apps/app` y `packages/ui`, así las variantes regionales (es-AR, es-VE)
// resuelven igual en ambos.

export type Locale = "es" | "es-AR" | "es-VE";

// Ensancha los literales de un diccionario `as const` a `string`, para que una
// variante regional pueda cambiar un texto sin chocar con los literales.
export type Stringify<T> = {
  [K in keyof T]: T[K] extends string
    ? string
    : T[K] extends readonly (infer U)[]
      ? readonly Stringify<U>[]
      : Stringify<T[K]>;
};

// Devuelve los mensajes del locale pedido; si todavía no tiene traducción
// propia, cae a la base (`fallback`) para no dejar la interfaz sin textos.
export function resolveLocale<T>(
  locales: Partial<Record<Locale, T>>,
  fallback: T,
  locale: Locale,
): T {
  return locales[locale] ?? fallback;
}
