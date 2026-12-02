import { describe, expect, it } from "vitest";
import { updateNumericInput } from "./numeric-input";

describe("edición del teclado numérico", () => {
  it("evita ceros iniciales y conserva una única coma decimal", () => {
    expect(updateNumericInput("0", "7")).toBe("7");
    expect(updateNumericInput("0", ",")).toBe("0,");
    expect(updateNumericInput("12,5", ",")).toBe("12,5");
    expect(updateNumericInput("12,", "5")).toBe("12,5");
  });
  it("permite corregir y reiniciar sin dejar el valor vacío", () => {
    expect(updateNumericInput("12,5", "backspace")).toBe("12,");
    expect(updateNumericInput("7", "backspace")).toBe("0");
    expect(updateNumericInput("12,5", "clear")).toBe("0");
  });
  it("limita a nueve dígitos sin truncar lo ya ingresado", () => {
    expect(updateNumericInput("12345678", "9")).toBe("123456789");
    expect(updateNumericInput("123456,789", "0")).toBe("123456,789");
    expect(updateNumericInput("123456789", "backspace")).toBe("12345678");
  });
});
