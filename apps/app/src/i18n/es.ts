// Textos en español que ve el usuario. Ningún componente escribe textos sueltos:
// todos salen de aquí (regla de AGENTS.md).
export const es = {
  home: {
    title: "Mostrador Libre",
    tagline: "Punto de venta e inventario para el comercio de barrio.",
    start: "Empezar",
    coreStatus: "Núcleo conectado:",
  },
  database: {
    openErrorTitle: "No se pudo abrir la base de datos",
    openErrorHelp:
      "Cierra la app y vuelve a abrirla. Si el problema sigue, comparte este detalle con quien te da soporte:",
  },
} as const;

export type Messages = typeof es;
