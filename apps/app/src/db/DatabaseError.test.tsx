import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { messages } from "@/i18n";
import { DatabaseError } from "./DatabaseError";

describe("pantalla de error de la base", () => {
  it("explica qué pasó y muestra el detalle técnico", () => {
    const html = renderToStaticMarkup(<DatabaseError error={new Error("disco lleno")} />);
    expect(html).toContain(messages.database.openErrorTitle);
    expect(html).toContain("disco lleno");
    expect(html).toContain('role="alert"');
  });

  it("acepta errores que no son Error", () => {
    expect(renderToStaticMarkup(<DatabaseError error="sin permiso" />)).toContain("sin permiso");
  });
});
