import type { FeatureDefinition } from "./feature";

/** Ids de las funciones del núcleo, para no escribirlos a mano en la interfaz. */
export const FEATURES = {
  saleByWeight: "sale.byWeight",
  scaleBarcodes: "sale.scaleBarcodes",
  credit: "credit.accounts",
  cashSessions: "cashSession.shifts",
  lowStockAlert: "stock.lowStockAlert",
  sellWithoutStock: "stock.sellWithoutStock",
  openAmount: "sale.openAmount",
  mixedChange: "checkout.mixedChange",
  expenses: "expense.daily",
} as const;

/**
 * Funciones iniciales (#73). Valores por defecto: lo que hoy hace la app sigue
 * prendido; lo nuevo que cambia la forma de trabajar arranca apagado.
 */
export const CORE_FEATURES: readonly FeatureDefinition[] = [
  {
    id: FEATURES.saleByWeight,
    description: "Productos por kilo o litro, con la cantidad en milésimas.",
    defaultEnabled: true,
  },
  {
    id: FEATURES.scaleBarcodes,
    description: "Leer etiquetas EAN-13 de la balanza con peso o importe (#54).",
    defaultEnabled: false,
    defaultsByBusinessType: { greengrocer: true, butcher: true },
    requires: [FEATURES.saleByWeight],
  },
  {
    id: FEATURES.credit,
    description: "Fiado: clientes con cuenta corriente, límite y abonos (#36).",
    defaultEnabled: true,
  },
  {
    id: FEATURES.cashSessions,
    description: "Turnos de caja con apertura, cierre y arqueo (#35).",
    defaultEnabled: true,
  },
  {
    id: FEATURES.lowStockAlert,
    description: "Aviso cuando el stock llega al mínimo (#55).",
    defaultEnabled: true,
    defaultsByBusinessType: { greengrocer: false, butcher: false },
  },
  {
    id: FEATURES.sellWithoutStock,
    description: "Permitir vender aunque el stock calculado sea cero o negativo.",
    defaultEnabled: true,
  },
  {
    id: FEATURES.openAmount,
    description: 'Vender un monto libre sin producto del catálogo ("varios") (#68).',
    defaultEnabled: true,
  },
  {
    id: FEATURES.mixedChange,
    description: "Dar el vuelto en dos monedas, p. ej. dólares y bolívares (#69).",
    defaultEnabled: false,
  },
  {
    id: FEATURES.expenses,
    description: "Gastos chicos pagados desde la caja y ganancia del día (#70).",
    defaultEnabled: false,
  },
];
