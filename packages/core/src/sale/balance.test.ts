import { describe, expect, it } from "vitest";
import { exchangeRate } from "../money/exchange-rate";
import { money } from "../money/money";
import { wholeQuantity } from "../money/quantity";
import { paymentBalance, remainingPaymentAmount } from "./balance";
import { addLine, emptyCart } from "./cart";
import { payment } from "./payment";
import { closeSale } from "./sale";

const cart = addLine(emptyCart("USD"), {
  id: "line",
  product: { id: "product", name: "Producto", saleUnit: "unit", price: money(1000, "USD") },
  quantity: wholeQuantity(1, "unit"),
});
const rate = exchangeRate({ from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-03" });
describe("saldo y monto exacto para cobrar", () => {
  it("suma pagos mixtos con core y limita el saldo pendiente a cero", () => {
    const payments = [
      payment({ method: "cash", amount: money(500, "USD") }),
      payment({ method: "mobile_payment", amount: money(18250, "VES"), exchangeRate: rate }),
    ];
    expect(paymentBalance(cart, payments)).toEqual({
      total: money(1000, "USD"),
      paid: money(1000, "USD"),
      due: money(0, "USD"),
    });
    expect(remainingPaymentAmount(cart, payments, "USD", null)).toEqual(money(0, "USD"));
    expect(
      paymentBalance(cart, [payment({ method: "cash", amount: money(2000, "USD") })]).due.minor,
    ).toBe(0);
  });
  it("calcula el exacto en otra moneda y admite una tasa en sentido inverso", () => {
    expect(remainingPaymentAmount(cart, [], "VES", rate)).toEqual(money(36500, "VES"));
    const reverse = exchangeRate({
      from: "VES",
      to: "USD",
      rate: "0.03",
      effectiveAt: "2026-12-03",
    });
    expect(remainingPaymentAmount(cart, [], "VES", reverse)).toEqual(money(33333, "VES"));
  });
  it("sube una unidad mínima si el redondeo dejaría un faltante", () => {
    const rate = exchangeRate({ from: "USD", to: "VES", rate: "0.333", effectiveAt: "2026-12-03" });
    const small = addLine(emptyCart("USD"), {
      id: "line",
      product: { id: "p", name: "P", saleUnit: "unit", price: money(101, "USD") },
      quantity: wholeQuantity(1, "unit"),
    });
    const amount = remainingPaymentAmount(small, [], "VES", rate);
    expect(amount).toEqual(money(34, "VES"));
    expect(() =>
      closeSale(small, [payment({ method: "cash", amount, exchangeRate: rate })]),
    ).not.toThrow();
  });
  it("cubre montos que se redondean a cero y rechaza tasas ausentes o ajenas", () => {
    const tiny = exchangeRate({
      from: "USD",
      to: "VES",
      rate: "0.000001",
      effectiveAt: "2026-12-03",
    });
    expect(remainingPaymentAmount(cart, [], "VES", tiny)).toEqual(money(1, "VES"));
    expect(() => remainingPaymentAmount(cart, [], "VES", null)).toThrow();
    expect(() => remainingPaymentAmount(cart, [], "EUR", rate)).toThrow();
  });
});
