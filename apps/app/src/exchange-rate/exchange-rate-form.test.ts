import { describe, expect, it } from "vitest";
import { isToday, todayIsoDate, validateExchangeRateForm } from "./exchange-rate-form";

describe("adaptador del formulario de tasa del día", () => {
  it("valida y normaliza la tasa con core, y usa hoy como vigencia", () => {
    const result = validateExchangeRateForm({ from: "USD", to: "VES", rate: "36.50000" });
    expect(result.data).toEqual({
      from: "USD",
      to: "VES",
      rate: "36.5",
      effectiveAt: todayIsoDate(),
    });
  });

  it("acepta tasas sin decimales y con muchos decimales", () => {
    expect(validateExchangeRateForm({ from: "USD", to: "VES", rate: "1450" }).data?.rate).toBe(
      "1450",
    );
    expect(
      validateExchangeRateForm({ from: "USD", to: "VES", rate: "245.12345678" }).data?.rate,
    ).toBe("245.12345678");
  });

  it.each(["", "0", "-1", "36,5", "1.123456789", "abc"])("rechaza tasa inválida: %s", (rate) => {
    expect(validateExchangeRateForm({ from: "USD", to: "VES", rate }).errors?.rate).toBeTruthy();
  });

  it("rechaza monedas iguales o no soportadas", () => {
    expect(validateExchangeRateForm({ from: "USD", to: "USD", rate: "1" }).errors).toMatchObject({
      to: expect.any(String),
    });
    expect(validateExchangeRateForm({ from: "USD", to: "XXX", rate: "1" }).errors?.to).toBeTruthy();
    expect(
      validateExchangeRateForm({ from: "XXX", to: "VES", rate: "1" }).errors?.from,
    ).toBeTruthy();
  });

  it("detecta si una fecha es la de hoy", () => {
    expect(isToday(todayIsoDate())).toBe(true);
    expect(isToday("2000-01-01")).toBe(false);
  });
});
