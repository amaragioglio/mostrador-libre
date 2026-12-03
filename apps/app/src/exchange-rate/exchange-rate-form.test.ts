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

  it("usa el día calendario local, no el de UTC", () => {
    // 20:30 y 23:59 del 2/12 local siguen siendo el día 2, aunque en UTC ya sea el 3.
    expect(todayIsoDate(new Date(2026, 11, 2, 20, 30))).toBe("2026-12-02");
    expect(todayIsoDate(new Date(2026, 11, 2, 23, 59))).toBe("2026-12-02");
    expect(todayIsoDate(new Date(2026, 11, 3, 0, 0))).toBe("2026-12-03");
    expect(isToday("2026-12-02", new Date(2026, 11, 2, 23, 59))).toBe(true);
    expect(isToday("2026-12-03", new Date(2026, 11, 2, 23, 59))).toBe(false);
  });
});
