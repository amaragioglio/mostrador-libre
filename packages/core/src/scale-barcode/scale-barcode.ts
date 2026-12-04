import { type Quantity, quantity } from "../money/quantity";

/**
 * Códigos de balanza EAN-13 (Systel, Kretz y similares).
 *
 * Una etiqueta de balanza es un EAN-13 con prefijo 20 o 21. Los dos primeros
 * dígitos identifican que es una etiqueta de balanza; el resto se reparte entre
 * el PLU, la medida (peso o importe) y el dígito verificador. Como cada balanza
 * se programa distinto, el formato (dónde empieza el PLU, cuántos dígitos y si
 * la medida es peso o importe) llega como parámetro.
 */

export type ScaleBarcodeMeasure = "weight" | "amount";

/** Formato de la etiqueta de balanza de un comercio (configurable). */
export interface ScaleBarcodeFormat {
  /** Posición (0-indexed) donde empieza el PLU dentro de los 13 dígitos. */
  readonly pluStart: number;
  /** Cuántos dígitos tiene el PLU. */
  readonly pluLength: number;
  /** Qué guarda el campo de medida: peso (kg) o importe (centavos). */
  readonly measure: ScaleBarcodeMeasure;
}

/** Etiqueta con peso: PLU + peso en milésimas de kg (0,750 kg = 750). */
export interface ScaleBarcodeWeight {
  readonly kind: "weight";
  readonly plu: string;
  readonly weight: Quantity;
}

/** Etiqueta con importe: PLU + importe en centavos (12,50 = 1250). */
export interface ScaleBarcodeAmount {
  readonly kind: "amount";
  readonly plu: string;
  /** Importe en la unidad mínima de la moneda del producto (centavos). */
  readonly amountMinor: number;
}

export type ScaleBarcode = ScaleBarcodeWeight | ScaleBarcodeAmount;

const SCALE_PREFIX = /^(20|21)\d{11}$/;

/** Verdadero si es una etiqueta de balanza (13 dígitos con prefijo 20 o 21). */
export function isScaleBarcode(barcode: string): boolean {
  return SCALE_PREFIX.test(barcode);
}

function assertValidFormat(format: ScaleBarcodeFormat): void {
  if (!Number.isSafeInteger(format.pluStart) || format.pluStart < 2) {
    throw new RangeError(
      `El PLU debe empezar en la posición 2 o más (se recibió ${format.pluStart})`,
    );
  }
  if (!Number.isSafeInteger(format.pluLength) || format.pluLength < 1) {
    throw new RangeError(`El PLU debe tener al menos un dígito (se recibió ${format.pluLength})`);
  }
  if (format.pluStart + format.pluLength > 11) {
    throw new RangeError("El PLU y la medida deben caber antes del dígito verificador");
  }
  if (format.measure !== "weight" && format.measure !== "amount") {
    throw new RangeError(`Medida desconocida: "${String(format.measure)}"`);
  }
}

/** Valida el dígito verificador EAN-13 (pesos 1 y 3 alternados, módulo 10). */
function hasValidCheckDigit(barcode: string): boolean {
  const weights = [1, 3, 1, 3, 1, 3, 1, 3, 1, 3, 1, 3];
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(barcode[i]) * (weights[i] ?? 0);
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(barcode[12]);
}

/**
 * Lee una etiqueta de balanza. Devuelve PLU + peso o importe según `format`;
 * `undefined` si no es una etiqueta de balanza o el dígito verificador no
 * coincide. Lanza si el `format` no describe una etiqueta válida.
 */
export function parseScaleBarcode(
  barcode: string,
  format: ScaleBarcodeFormat,
): ScaleBarcode | undefined {
  if (!isScaleBarcode(barcode)) return undefined;
  assertValidFormat(format);
  if (!hasValidCheckDigit(barcode)) return undefined;

  const plu = barcode.slice(format.pluStart, format.pluStart + format.pluLength);
  const measureDigits = barcode.slice(format.pluStart + format.pluLength, 12);
  const measure = Number(measureDigits);

  if (format.measure === "weight") {
    return { kind: "weight", plu, weight: quantity(measure, "kg") };
  }
  return { kind: "amount", plu, amountMinor: measure };
}
