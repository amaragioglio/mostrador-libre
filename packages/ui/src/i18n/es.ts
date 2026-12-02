import type { Stringify } from "./locale";

export const es = {
  keypad: {
    clear: "Borrar todo",
    backspace: "Borrar último dígito",
    decimal: "Separador decimal",
    separator: ",",
  },
} as const;

export type Messages = Stringify<typeof es>;
