export type NumericInputKey = `${number}` | "," | "clear" | "backspace";

/** Edición de texto decimal de muestra; no interpreta ni calcula dinero. */
export function updateNumericInput(value: string, key: NumericInputKey): string {
  if (key === "clear") return "0";
  if (key === "backspace") return value.slice(0, -1) || "0";
  if (key === ",") return value.includes(",") ? value : `${value},`;
  if (!/^\d$/.test(key) || value.replace(",", "").length >= 9) return value;
  return value === "0" ? key : value + key;
}
