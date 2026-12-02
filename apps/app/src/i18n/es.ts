// Todos los textos de la pantalla de muestra viven aquí.
import type { Stringify } from "@mostrador-libre/ui";

export const es = {
  showcase: {
    brand: "Mostrador Libre",
    brandMark: "m.",
    eyebrow: "SISTEMA DE DISEÑO · BASE 01",
    title: "Hecho para el mostrador.",
    description: "Todo a mano. Todo a la vista. Una base clara para atender sin perder el ritmo.",
    theme: "Cambiar modo de color",
    light: "Modo claro",
    dark: "Modo oscuro",
    demo: "Pantalla de muestra",
    demoHint: "Datos de ejemplo. Aquí no se registra ninguna venta.",
    productsTitle: "Productos a un toque",
    productsHint: "Toca una tarjeta para probar su selección.",
    productsNumber: "01",
    products: [
      { name: "Arroz blanco", code: "ALM · 001", unit: "por unidad" },
      { name: "Tomate redondo", code: "VER · 002", unit: "por kg" },
    ],
    search: "Buscar un producto",
    searchPlaceholder: "Nombre o código",
    searchHint: "Campo de muestra: escribe para ver cómo responde.",
    selected: "Seleccionado para la muestra:",
    noSelection: "Sin selección",
    quantityTitle: "Teclado numérico",
    quantityNumber: "02",
    quantity: "Cantidad de muestra",
    quantityHint: "Prueba los números, la coma y el borrado.",
    keypad: "Teclado de cantidad de muestra",
    amountTitle: "El total, bien visible",
    amountNumber: "03",
    total: "Total de ejemplo",
    currency: "Pesos argentinos · ARS",
    charge: "Probar botón de cobro",
    chargeFeedback: "Botón probado",
    chargeHint: "Esto es una demostración visual. No se guardó una venta.",
    buttonsTitle: "Una acción clara en cada paso",
    buttonsNumber: "04",
    buttonsHint: "Botones de 48 px o más, con estados visibles al tocar o usar el teclado.",
    primary: "Principal",
    secondary: "Secundario",
    outline: "Contorno",
    ghost: "Discreto",
    destructive: "Acción delicada",
    disabled: "No disponible",
    buttonFeedback: "Variante probada:",
    fieldsTitle: "Campos que acompañan",
    fieldsNumber: "05",
    fieldLabel: "Código del producto",
    fieldHint: "Un dato por campo, con su etiqueta siempre visible.",
    fieldError: "Ejemplo de error: revisa el código ingresado.",
    disabledField: "Campo no disponible",
    disabledValue: "Solo de muestra",
    alertsTitle: "Avisos que se entienden",
    alertsNumber: "06",
    alerts: {
      info: {
        title: "Una ayuda a tiempo",
        body: "La información importante queda cerca de la acción.",
      },
      success: { title: "Todo listo", body: "Confirmación de ejemplo: el paso terminó bien." },
      warning: {
        title: "Revisa antes de seguir",
        body: "Una advertencia visible, con texto además de color.",
      },
      danger: {
        title: "Algo necesita atención",
        body: "Un error claro indica qué hay que revisar.",
      },
    },
    footer: "Letra grande. Buen contraste. Espacio para tocar.",
    footerDetail: "Base visual para el comercio de barrio · Sin recursos externos",
  },
  database: {
    openErrorTitle: "No se pudo abrir la base de datos",
    openErrorHelp:
      "Cierra la app y vuelve a abrirla. Si el problema sigue, comparte este detalle con quien te da soporte:",
  },
} as const;

// `es` queda `as const` para que la base sea exacta, pero `Messages` ensancha
// los textos a `string` (con `Stringify`, el mecanismo compartido): así una
// variante regional puede cambiar una frase sin pelear con los literales.
export type Messages = Stringify<typeof es>;
