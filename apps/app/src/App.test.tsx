import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { messages } from "./i18n";

describe("pantalla de muestra", () => {
  const html = renderToStaticMarkup(<App />);

  it("identifica los datos de ejemplo y muestra los cinco componentes", () => {
    expect(html).toContain(messages.showcase.demoHint);
    expect(html).toContain('data-slot="button"');
    expect(html).toContain("<input");
    expect(html).toContain("ml-keypad");
    expect(html).toContain("ml-product");
    expect(html).toContain("ml-alert");
  });

  it("muestra montos formateados por el núcleo y etiquetas accesibles", () => {
    expect(html).toContain("3.650,00");
    expect(html).toContain('aria-label="Cambiar modo de color"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('role="status"');
  });
});
