import { CORE_PACKAGE_NAME } from "@mostrador-libre/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { messages } from "./i18n";

describe("pantalla de inicio", () => {
  const html = renderToStaticMarkup(<App />);

  it("muestra el nombre de la app", () => {
    expect(html).toContain("Mostrador Libre");
  });

  it("muestra un botón", () => {
    expect(html).toMatch(new RegExp(`<button[^>]*>${messages.home.start}</button>`));
  });

  it("muestra algo que viene de packages/core", () => {
    expect(html).toContain(CORE_PACKAGE_NAME);
  });
});
