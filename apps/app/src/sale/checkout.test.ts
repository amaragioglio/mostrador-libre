import {
  addLine,
  emptyCart,
  exchangeRate,
  money,
  payment,
  wholeQuantity,
} from "@mostrador-libre/core";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n";
import { amountInput, checkoutError, parsePayment, quickAmounts, submitCheckout } from "./checkout";
import { saveSale } from "./save-sale";

const cart = addLine(emptyCart("USD"), {
  id: "line",
  product: { id: "rice", name: "Arroz", saleUnit: "unit", price: money(1000, "USD") },
  quantity: wholeQuantity(1, "unit"),
});
const rate = exchangeRate({ from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-03" });

describe("adaptador de cobro", () => {
  it.each(["es-AR", "es-VE"])("usa %s en los montos, sin cambiar moneda ni centavos", (locale) => {
    const amount = money(Number.MAX_SAFE_INTEGER, "VES");
    expect(
      parsePayment("cash", amountInput(amount, locale), "VES", "VES", null, locale).data?.amount,
    ).toEqual(amount);
    expect(
      parsePayment("mobile_payment", "182,50", "VES", "USD", rate, locale).data?.exchangeRate,
    ).toEqual(rate);
  });
  it("valida con los esquemas de core sin perder centavos", () => {
    expect(parsePayment("cash", "12,50", "USD", "USD", rate, "es-AR").data).toEqual(
      payment({ method: "cash", amount: money(1250, "USD") }),
    );
    expect(
      parsePayment("mobile_payment", "182,50", "VES", "USD", rate, "es-AR").data?.exchangeRate,
    ).toEqual(rate);
    for (const value of ["", "0", "-1", "12,501", "NaN"])
      expect(parsePayment("cash", value, "USD", "USD", null, "es-AR").success).toBe(false);
    expect(parsePayment("invalid", "10", "USD", "USD", null, "es-AR").success).toBe(false);
    expect(parsePayment("cash", "1,50", "CLP", "CLP", null, "es-AR").success).toBe(false);
  });
  it("los montos rápidos y el texto exacto conservan la moneda y decimales", () => {
    expect(quickAmounts("USD", "es-AR").map((item) => item.minor)).toEqual([
      100, 500, 1000, 2000, 5000, 10000,
    ]);
    expect(quickAmounts("CLP", "es-AR")[0]).toEqual(money(1, "CLP"));
    expect(
      parsePayment("cash", amountInput(money(123456, "VES"), "es-AR"), "VES", "VES", null, "es-AR")
        .data?.amount,
    ).toEqual(money(123456, "VES"));
  });
  it("cierra con core antes de llamar a saveSale y entrega los pagos y tasas separados", async () => {
    const payments = [
      payment({ method: "cash", amount: money(500, "USD") }),
      payment({ method: "mobile_payment", amount: money(20000, "VES"), exchangeRate: rate }),
    ];
    const save = vi.fn().mockResolvedValue({ persisted: false });
    const result = await submitCheckout(
      cart,
      payments,
      { changeCurrency: "VES", changeExchangeRate: rate },
      save,
    );
    expect(result.sale.change?.amount).toEqual(money(1750, "VES"));
    expect(result.sale.payments).toEqual(payments);
    expect(save).toHaveBeenCalledExactlyOnceWith(result.sale);
    expect(result.persisted).toBe(false);
    expect(await saveSale(result.sale)).toEqual({ persisted: false });
  });
  it("no llama al guardado si falta dinero o se pretende dar vuelto sin efectivo", async () => {
    const save = vi.fn();
    await expect(submitCheckout(cart, [], {}, save)).rejects.toThrow();
    await expect(
      submitCheckout(cart, [payment({ method: "card", amount: money(2000, "USD") })], {}, save),
    ).rejects.toThrow();
    expect(save).not.toHaveBeenCalled();
    expect(checkoutError({})).toBe(messages.checkout.errors.invalid);
  });
  it("un fallo del adaptador no cambia el carrito ni los pagos y permite reintentar", async () => {
    const payments = [payment({ method: "cash", amount: money(1000, "USD") })];
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error("disco"))
      .mockResolvedValue({ persisted: false });
    await expect(submitCheckout(cart, payments, {}, save)).rejects.toThrow("disco");
    expect(cart.lines).toHaveLength(1);
    expect(payments).toHaveLength(1);
    await expect(submitCheckout(cart, payments, {}, save)).resolves.toMatchObject({
      persisted: false,
    });
  });
});
