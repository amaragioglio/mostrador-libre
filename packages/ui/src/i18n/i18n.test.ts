import { describe, expect, it } from "vitest";
import type { Messages } from "./es";
import { es } from "./es";
import { getMessages, messages } from "./index";

// Mismo mecanismo de locales que apps/app: el teclado también resuelve
// variantes regionales con fallback a la base en español.
describe("i18n de packages/ui", () => {
  it("expone los textos del teclado en español", () => {
    expect(messages.keypad.clear).toBe("Borrar todo");
    expect(messages.keypad.separator).toBe(",");
  });

  it("resuelve variantes regionales cayendo a la base", () => {
    expect(getMessages("es-AR").keypad.clear).toBe("Borrar todo");
    expect(getMessages("es-VE").keypad.clear).toBe("Borrar todo");
  });

  it("permite variantes regionales con textos distintos", () => {
    const esVE: Messages = { keypad: { ...es.keypad, separator: "." } };
    expect(esVE.keypad.separator).toBe(".");
  });
});
