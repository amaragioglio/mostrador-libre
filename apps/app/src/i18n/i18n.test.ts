import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { currentLocale, getMessages, messages } from "./index";

// Todo texto visible sale de src/i18n (AGENTS.md). Este archivo lo protege de
// dos maneras:
// 1. Verifica la estructura de locales (base + variantes regionales).
// 2. Detecta textos sueltos en componentes: como el código se escribe en inglés,
//    cualquier carácter del español en un componente es texto hardcodeado; y,
//    además, revisa los atributos que solo llevan texto (placeholder, title...).

const i18nDir = import.meta.dirname;
const srcDir = join(i18nDir, "..");
const componentsDir = join(srcDir, "components");

describe("base de traducciones", () => {
  it("expone los textos en español por defecto", () => {
    expect(currentLocale).toBe("es");
    expect(messages.home.title).toBe("Mostrador Libre");
    expect(messages.home.start).toBe("Empezar");
  });

  it("resuelve las variantes regionales cayendo a la base en español", () => {
    for (const locale of ["es", "es-AR", "es-VE"] as const) {
      expect(getMessages(locale).home.title).toBe("Mostrador Libre");
    }
  });
});

describe("textos sueltos en componentes", () => {
  const files = componentFiles();

  it("escanea los componentes reales de la app", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it("ningún componente tiene caracteres del español", () => {
    for (const file of files) {
      const source = stripComments(readFileSync(file, "utf8"));
      const found = source.match(/[áéíóúñüÁÉÍÓÚÑÜ¿¡]/g);
      expect(found, `${file} escribe texto en español fuera de src/i18n`).toBeNull();
    }
  });

  it("ningún componente escribe texto en atributos de solo texto", () => {
    const attribute =
      /\b(?:placeholder|title|alt|aria-label|aria-description)="([^"]*[A-Za-z][^"]*)"/g;
    for (const file of files) {
      const source = stripComments(readFileSync(file, "utf8"));
      const found = [...source.matchAll(attribute)].map((match) => match[1] ?? "");
      expect(found, `${file} escribe texto en un atributo fuera de src/i18n`).toEqual([]);
    }
  });
});

// Los comentarios van en español (AGENTS.md), así que se descartan antes de
// buscar texto suelto: lo que queda es solo código y strings.
function stripComments(source: string): string {
  return source
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
}

// Los componentes son App.tsx y todo lo que esté bajo src/components.
function componentFiles(): string[] {
  return [join(srcDir, "App.tsx"), ...tsxFiles(componentsDir)];
}

function tsxFiles(dir: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      result.push(...tsxFiles(full));
    } else if (entry.endsWith(".tsx")) {
      result.push(full);
    }
  }
  return result;
}
