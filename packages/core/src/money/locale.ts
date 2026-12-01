import { type CurrencyCode, minorUnits } from "./currency";
import { formatCanonicalDecimal, parseCanonicalDecimal, toSafeInteger } from "./decimal";
import { MoneyError } from "./errors";
import { type Money, money } from "./money";
import { QUANTITY_SCALE, type Quantity, type QuantityUnit, quantity } from "./quantity";

/**
 * Lectura y formato según el país. es-VE y es-AR escriben "1.234,56";
 * es-MX y en-US escriben "1,234.56". Los separadores salen de Intl, no de una
 * tabla escrita a mano.
 */

interface Separators {
  group: string;
  decimal: string;
}

const separatorCache = new Map<string, Separators>();

function separatorsFor(locale: string): Separators {
  const cached = separatorCache.get(locale);
  if (cached) return cached;
  const parts = new Intl.NumberFormat(locale, { useGrouping: true }).formatToParts(1234567.5);
  const separators = {
    group: parts.find((p) => p.type === "group")?.value ?? ",",
    decimal: parts.find((p) => p.type === "decimal")?.value ?? ".",
  };
  separatorCache.set(locale, separators);
  return separators;
}

const SPACES = /[\s\u00A0\u202F]/g;
const SPACE = /[\s\u00A0\u202F]/;
/** Símbolos o letras de moneda permitidos junto al número: "$", "US$", "Bs.", euro. */
const CURRENCY_TEXT = /^[\p{L}$\u20AC.]+$/u;

/**
 * Convierte lo que escribe una persona ("1.234,5", "$ 12,50", "Bs. 36,5") a
 * decimal canónico con punto ("1234.5"). Es estricto: "1.5" en es-AR es un
 * error (el punto agrupa miles), no 15 ni 1,5. Nunca redondea en silencio.
 */
export function parseDecimalInput(input: string, locale: string, maxScale: number): string {
  const { group, decimal } = separatorsFor(locale);
  const trimmed = input.trim();
  const fail = (): never => {
    throw new MoneyError("INVALID_AMOUNT", `"${input}" no es un número válido para ${locale}`);
  };

  // Separar un prefijo o sufijo no numérico (símbolo de moneda, signo).
  const match = /^([^\d]*?)(\d[\d.,\s\u00A0\u202F]*?)([^\d]*)$/.exec(trimmed);
  if (!match) return fail();
  const [, prefix = "", rawBody = "", suffix = ""] = match;
  const negative = prefix.includes("-") || suffix.trim() === "-";
  const prefixText = prefix.replace(/[-\s\u00A0\u202F]/g, "");
  const suffixText = suffix.replace(/[-\s\u00A0\u202F]/g, "");
  if (prefixText !== "" && !CURRENCY_TEXT.test(prefixText)) return fail();
  if (suffixText !== "" && !CURRENCY_TEXT.test(suffixText)) return fail();

  // Los espacios solo valen como separador de miles si el país agrupa con espacio.
  const body = rawBody.trim();
  const groupIsSpace = SPACE.test(group);
  if (!groupIsSpace && SPACE.test(body)) return fail();
  const compact = groupIsSpace ? body.replace(SPACES, group) : body;

  const decimalParts = compact.split(decimal);
  if (decimalParts.length > 2) return fail();
  const [integerRaw = "", fraction = ""] = decimalParts;
  if (!/^\d*$/.test(fraction)) return fail();

  const groups = integerRaw.split(group);
  const validGrouping =
    groups.length === 1
      ? /^\d+$/.test(integerRaw)
      : /^\d{1,3}$/.test(groups[0] ?? "") && groups.slice(1).every((g) => /^\d{3}$/.test(g));
  if (!validGrouping) return fail();

  const canonical = `${negative ? "-" : ""}${groups.join("")}${fraction ? `.${fraction}` : ""}`;
  // Valida decimales máximos con el mismo parser exacto.
  parseCanonicalDecimal(canonical, maxScale);
  return canonical;
}

/** "12,50" en es-AR con ARS → `money(1250, "ARS")`. */
export function parseMoney(input: string, currency: CurrencyCode, locale: string): Money {
  const digits = minorUnits(currency);
  const canonical = parseDecimalInput(input, locale, digits);
  return money(toSafeInteger(parseCanonicalDecimal(canonical, digits)), currency);
}

/** "0,750" en es-VE con kg → `quantity(750, "kg")`. */
export function parseQuantity(input: string, unit: QuantityUnit, locale: string): Quantity {
  const canonical = parseDecimalInput(input, locale, QUANTITY_SCALE);
  return quantity(toSafeInteger(parseCanonicalDecimal(canonical, QUANTITY_SCALE)), unit);
}

/** `money(1250, "USD")` en es-VE → "US$ 12,50" (el símbolo exacto lo decide Intl). */
export function formatMoney(amount: Money, locale: string): string {
  const digits = minorUnits(amount.currency);
  const formatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: amount.currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  // Intl acepta el decimal como texto: se formatea exacto, sin pasar por float.
  return formatter.format(formatCanonicalDecimal(BigInt(amount.minor), digits) as `${number}`);
}

/** Solo el número, sin la unidad: `quantity(750, "kg")` en es-AR → "0,75". */
export function formatQuantityValue(q: Quantity, locale: string): string {
  const formatter = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: QUANTITY_SCALE,
  });
  return formatter.format(formatCanonicalDecimal(BigInt(q.milli), QUANTITY_SCALE) as `${number}`);
}
