import { type CurrencyCode, minorUnits } from "./currency";
import { formatCanonicalDecimal, parseCanonicalDecimal, toSafeInteger } from "./decimal";
import { MoneyError } from "./errors";
import { type Money, money } from "./money";
import { QUANTITY_SCALE, type Quantity, type QuantityUnit, quantity } from "./quantity";

/**
 * Lectura y formato según el país. es-VE y es-AR escriben "1.234,56";
 * es-MX y en-US escriben "1,234.56". Los separadores y los símbolos de moneda
 * salen de Intl, no de una tabla escrita a mano.
 */

interface Separators {
  group: string;
  decimal: string;
}

const SPACES = /[\s\u00A0\u202F]+/g;
const SPACE = /[\s\u00A0\u202F]/;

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

/**
 * Formas habituales de escribir una moneda que Intl no siempre emite.
 * Solo se aceptan para su propia moneda: "USD 10" en un campo en VES es error.
 */
const EXTRA_CURRENCY_TEXT: Partial<Record<CurrencyCode, readonly string[]>> = {
  USD: ["$", "US$", "U$S"],
  VES: ["Bs", "Bs.", "Bs.S", "Bs.S.", "Bs.D", "Bs.D."],
  PEN: ["S/", "S/."],
  BOB: ["Bs", "Bs."],
  PYG: ["Gs", "Gs.", "₲"],
  DOP: ["RD$"],
  NIO: ["C$"],
  PAB: ["B/."],
  BRL: ["R$"],
  CRC: ["₡"],
  EUR: ["€"],
};

/** Normaliza para comparar textos de moneda: sin espacios y en minúsculas. */
function normalizeAffix(text: string): string {
  return text.replace(SPACES, "").toLowerCase();
}

const affixCache = new Map<string, readonly string[]>();

/** Textos válidos para `currency` en `locale`, del más largo al más corto. */
function currencyTextsFor(currency: CurrencyCode, locale: string): readonly string[] {
  const key = `${currency}|${locale}`;
  const cached = affixCache.get(key);
  if (cached) return cached;
  const texts = new Set<string>([currency, ...(EXTRA_CURRENCY_TEXT[currency] ?? [])]);
  for (const display of ["symbol", "narrowSymbol", "code"] as const) {
    const part = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: display,
    })
      .formatToParts(1)
      .find((p) => p.type === "currency");
    if (part) texts.add(part.value);
  }
  const sorted = [...texts]
    .map(normalizeAffix)
    .filter((text) => text !== "")
    .sort((a, b) => b.length - a.length);
  affixCache.set(key, sorted);
  return sorted;
}

interface StrippedInput {
  negative: boolean;
  body: string;
}

/**
 * Si `text` empieza (o termina) con uno de los textos de moneda, devuelve
 * cuántos caracteres ocupa. Compara sin espacios ni mayúsculas y prueba del
 * texto más largo al más corto, así "Bs.50" reconoce "Bs." completo y el punto
 * nunca se confunde con un separador decimal.
 */
function affixLength(text: string, currencyTexts: readonly string[], atEnd: boolean): number {
  const chars = atEnd ? [...text].reverse() : [...text];
  for (const affix of currencyTexts) {
    const target = atEnd ? [...affix].reverse() : [...affix];
    let i = 0;
    let j = 0;
    while (i < chars.length && j < target.length) {
      const char = chars[i] ?? "";
      if (SPACE.test(char)) {
        i++;
        continue;
      }
      if (char.toLowerCase() !== target[j]) break;
      i++;
      j++;
    }
    if (j === target.length) return i;
  }
  return 0;
}

/**
 * Quita el signo y, si se permite, un texto de moneda al principio o al final.
 * Un texto que no corresponde a la moneda del campo es un error.
 */
function stripSignAndCurrency(
  input: string,
  currencyTexts: readonly string[],
): StrippedInput | null {
  let rest = input.replace(SPACES, " ").trim();
  let negative = false;
  const takeSign = () => {
    if (!negative && rest.startsWith("-")) {
      negative = true;
      rest = rest.slice(1).trim();
    }
  };

  takeSign();
  const prefixLength = affixLength(rest, currencyTexts, false);
  if (prefixLength > 0) {
    rest = rest.slice(prefixLength).trim();
    takeSign();
  } else {
    const suffixLength = affixLength(rest, currencyTexts, true);
    if (suffixLength > 0) rest = rest.slice(0, rest.length - suffixLength).trim();
  }
  // Lo que queda tiene que ser solo el número: cualquier otro texto es un error.
  if (!/^[\d.,]/.test(rest) || !/\d$/.test(rest)) return null;
  return { negative, body: rest };
}

/**
 * Convierte lo que escribe una persona ("1.234,5", "$ 12,50", "Bs. 36,5") a
 * decimal canónico con punto ("1234.5"). Es estricto: "1.5" en es-AR es un
 * error (el punto agrupa miles), no 15 ni 1,5. Nunca redondea en silencio.
 * `currencyTexts` lista los textos de moneda permitidos (vacío: ninguno).
 */
export function parseDecimalInput(
  input: string,
  locale: string,
  maxScale: number,
  currencyTexts: readonly string[] = [],
): string {
  const { group, decimal } = separatorsFor(locale);
  const fail = (): never => {
    throw new MoneyError("INVALID_AMOUNT", `"${input}" no es un número válido para ${locale}`);
  };

  const stripped = stripSignAndCurrency(input, currencyTexts);
  if (!stripped) return fail();
  const { negative, body } = stripped;

  // Los espacios solo valen como separador de miles si el país agrupa con espacio.
  const groupIsSpace = SPACE.test(group);
  if (!groupIsSpace && SPACE.test(body)) return fail();
  const compact = groupIsSpace ? body.replace(SPACES, group) : body;
  if (!/^[\d.,\u00A0\u202F ]+$/.test(compact)) return fail();

  const decimalParts = compact.split(decimal);
  if (decimalParts.length > 2) return fail();
  const [integerRaw = "", fraction = ""] = decimalParts;
  if (!/^\d*$/.test(fraction)) return fail();
  if (decimalParts.length === 2 && fraction === "") return fail();

  // Se permite empezar por el separador decimal: ",50" en es-AR = 0,50.
  const integerDigits = integerRaw === "" ? "0" : integerRaw;
  if (integerRaw === "" && fraction === "") return fail();
  const groups = integerDigits.split(group);
  const validGrouping =
    groups.length === 1
      ? /^\d+$/.test(integerDigits)
      : /^\d{1,3}$/.test(groups[0] ?? "") && groups.slice(1).every((g) => /^\d{3}$/.test(g));
  if (!validGrouping) return fail();

  const canonical = `${negative ? "-" : ""}${groups.join("")}${fraction ? `.${fraction}` : ""}`;
  // Valida decimales máximos con el mismo parser exacto.
  parseCanonicalDecimal(canonical, maxScale);
  return canonical;
}

/**
 * "12,50" en es-AR con ARS → `money(1250, "ARS")`. Acepta el símbolo o el
 * código de la moneda del campo ("$ 12,50", "ARS 12,50"), nunca el de otra.
 */
export function parseMoney(input: string, currency: CurrencyCode, locale: string): Money {
  const digits = minorUnits(currency);
  const canonical = parseDecimalInput(input, locale, digits, currencyTextsFor(currency, locale));
  return money(toSafeInteger(parseCanonicalDecimal(canonical, digits)), currency);
}

/** "0,750" en es-VE con kg → `quantity(750, "kg")`. No acepta texto alrededor. */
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
