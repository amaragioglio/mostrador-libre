import {
  addLine,
  type CurrencyCode,
  closeSale,
  emptyCart,
  money,
  payment,
  quantity,
  type Sale,
  wholeQuantity,
} from "@mostrador-libre/core";

// Datos de ejemplo para la vista previa, mientras la app no tenga aún la
// pantalla de venta que produce una `Sale` real. No se guarda ninguna venta.
export const sampleStore = {
  name: "Bodegón La Esquina",
  address: "Av. Siempre Viva 123",
  phone: "555 123 456",
  taxId: "RUC J-12345678-9",
} as const;

/** Venta cerrada de ejemplo: 7,70 USD, pagada con 10 USD (vuelto 2,30 USD). */
export function sampleSale(currency: CurrencyCode = "USD"): Sale {
  let cart = emptyCart(currency);
  cart = addLine(cart, {
    id: "l1",
    product: { id: "p1", name: "Harina de maíz", saleUnit: "unit", price: money(250, currency) },
    quantity: wholeQuantity(2, "unit"),
  });
  cart = addLine(cart, {
    id: "l2",
    product: { id: "p2", name: "Tomate redondo", saleUnit: "kg", price: money(120, currency) },
    quantity: quantity(750, "kg"),
  });
  cart = addLine(cart, {
    id: "l3",
    product: { id: "p3", name: "Leche entera", saleUnit: "l", price: money(180, currency) },
    quantity: wholeQuantity(1, "l"),
  });
  return closeSale(cart, [payment({ method: "cash", amount: money(1000, currency) })]);
}
