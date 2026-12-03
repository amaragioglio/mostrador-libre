import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "@babel/parser";
import type { Node } from "@babel/types";
import * as t from "@babel/types";
import { describe, expect, it } from "vitest";
import type { Messages } from "./es";
import { es } from "./es";
import { currentLocale, getMessages, messages } from "./index";

// Todo texto visible sale de los archivos de traducción (AGENTS.md). Este
// archivo lo protege de dos maneras:
// 1. Verifica la estructura de locales (base + variantes regionales con fallback).
// 2. Detecta texto suelto en componentes con el AST de Babel: no depende de
//    tildes ni del tipo de comillas, y cubre apps/app y packages/ui.

describe("base de traducciones", () => {
  it("expone los textos en español por defecto", () => {
    expect(currentLocale).toBe("es");
    expect(messages.showcase.brand).toBe("Mostrador Libre");
    expect(messages.showcase.charge).toBe("Probar botón de cobro");
  });

  it("resuelve las variantes regionales cayendo a la base en español", () => {
    for (const locale of ["es", "es-AR", "es-VE"] as const) {
      expect(getMessages(locale).showcase.brand).toBe("Mostrador Libre");
    }
  });

  it("permite variantes regionales con textos distintos", () => {
    // Si `Messages` conservara los literales de `as const`, este texto distinto
    // no compilaría (el issue: Empezá no es asignable al literal Empezar).
    const esAR: Messages = {
      showcase: { ...es.showcase, brand: "Mostrador Libre · Argentina" },
      database: es.database,
      store: es.store,
      catalog: es.catalog,
      sale: es.sale,
      checkout: es.checkout,
      exchangeRate: es.exchangeRate,
      catalogImport: es.catalogImport,
      priceChanges: es.priceChanges,
      users: es.users,
      ticket: es.ticket,
    };
    expect(esAR.showcase.brand).toBe("Mostrador Libre · Argentina");
  });
});

describe("detector de texto suelto", () => {
  it("detecta texto literal entre etiquetas", () => {
    expect(findLooseText("<button>Empezar</button>")).toEqual(['texto: "Empezar"']);
  });

  it("detecta atributos de texto con comillas dobles o simples", () => {
    expect(findLooseText('<input title="Buscar" />')).toEqual(['atributo title: "Buscar"']);
    expect(findLooseText("<input title='Guardar' />")).toEqual(['atributo title: "Guardar"']);
  });

  it("detecta atributos de texto con cadena dentro de una expresión", () => {
    expect(findLooseText('<input placeholder={"Buscar producto"} />')).toEqual([
      'atributo placeholder: "Buscar producto"',
    ]);
    expect(findLooseText("<input aria-label={'Guardar'} />")).toEqual([
      'atributo aria-label: "Guardar"',
    ]);
  });

  it("detecta texto literal dentro de una expresión como hijo", () => {
    expect(findLooseText('<button>{"Empezar"}</button>')).toEqual([
      'texto en expresión: "Empezar"',
    ]);
  });

  it("detecta template literals en atributos de texto", () => {
    expect(findLooseText("<input aria-label={`Guardar`} />")).toEqual([
      'atributo aria-label: "Guardar"',
    ]);
  });

  it("detecta props visibles de los componentes compartidos", () => {
    expect(findLooseText('<Field label="Buscar" hint="Escribe el nombre" />')).toEqual([
      'atributo label: "Buscar"',
      'atributo hint: "Escribe el nombre"',
    ]);
    expect(findLooseText('<ProductCard name="Arroz" unit="por kg" />')).toEqual([
      'atributo name: "Arroz"',
      'atributo unit: "por kg"',
    ]);
  });

  it("ignora las traducciones, los atributos no textuales y las variables", () => {
    expect(findLooseText("<button>{t.start}</button>")).toEqual([]);
    expect(findLooseText('<input aria-label={t.theme} className="ml-field" />')).toEqual([]);
    expect(
      findLooseText('<span aria-hidden="true">{theme === "light" ? "☀" : "◐"}</span>'),
    ).toEqual([]);
  });
});

describe("textos sueltos en componentes", () => {
  const files = componentFiles();

  it("escanea los componentes de la app y de packages/ui", () => {
    expect(files).toContain(join(srcDir, "App.tsx"));
    expect(files).toContain(join(uiSrcDir, "components", "button.tsx"));
  });

  it("ningún componente escribe texto suelto", () => {
    for (const file of files) {
      const found = findLooseText(readFileSync(file, "utf8"));
      expect(found, `${file} escribe texto fuera de un archivo de traducción`).toEqual([]);
    }
  });
});

const i18nDir = import.meta.dirname;
const srcDir = join(i18nDir, "..");
const uiSrcDir = join(i18nDir, "..", "..", "..", "..", "packages", "ui", "src");

// Atributos o props cuyo valor se muestra tal cual al usuario. Además de los
// nativos (placeholder, title...), cubre las props visibles de los componentes
// compartidos: Field (label, hint, error) y ProductCard (name, unit, code, price).
const TEXT_ATTRIBUTES = new Set([
  "placeholder",
  "title",
  "alt",
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "label",
  "hint",
  "error",
  "name",
  "unit",
  "code",
  "price",
]);

const LETTER = /[A-Za-zÁÉÍÓÚÑÜáéíóúñü]/;

// Devuelve una descripción de cada texto suelto encontrado en `source`.
function findLooseText(source: string): string[] {
  const ast = parse(source, { sourceType: "module", plugins: ["jsx", "typescript"] });
  const found: string[] = [];

  walk(ast, null, (node, parent) => {
    if (t.isJSXText(node)) {
      const text = node.value.trim();
      if (LETTER.test(text)) found.push(`texto: ${JSON.stringify(text)}`);
      return;
    }
    if (t.isJSXAttribute(node)) {
      const name = t.isJSXIdentifier(node.name) ? node.name.name : "";
      const value = node.value;
      if (value && t.isStringLiteral(value) && TEXT_ATTRIBUTES.has(name)) {
        if (LETTER.test(value.value)) {
          found.push(`atributo ${name}: ${JSON.stringify(value.value)}`);
        }
      }
      return;
    }
    if (t.isJSXExpressionContainer(node)) {
      const text = literalText(node.expression);
      if (text === null || !LETTER.test(text)) return;
      if (parent && t.isJSXAttribute(parent)) {
        const name = t.isJSXIdentifier(parent.name) ? parent.name.name : "";
        if (TEXT_ATTRIBUTES.has(name)) {
          found.push(`atributo ${name}: ${JSON.stringify(text)}`);
        }
      } else {
        found.push(`texto en expresión: ${JSON.stringify(text)}`);
      }
    }
  });

  return found;
}

// Texto literal de una expresión si es una cadena o template literal; si no, null.
function literalText(expression: Node): string | null {
  if (t.isStringLiteral(expression)) return expression.value;
  if (t.isTemplateLiteral(expression)) {
    return expression.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw).join("");
  }
  return null;
}

function walk(
  node: Node,
  parent: Node | null,
  visit: (node: Node, parent: Node | null) => void,
): void {
  visit(node, parent);
  const keys = t.VISITOR_KEYS[node.type] ?? [];
  for (const key of keys) {
    const child = (node as unknown as Record<string, unknown>)[key];
    if (Array.isArray(child)) {
      for (const item of child) {
        if (isNode(item)) walk(item, node, visit);
      }
    } else if (isNode(child)) {
      walk(child, node, visit);
    }
  }
}

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "type" in value;
}

// Componentes de la app y de packages/ui: todo .tsx que no sea una prueba.
function componentFiles(): string[] {
  return [...tsxFiles(srcDir), ...tsxFiles(uiSrcDir)].filter((file) => !file.endsWith(".test.tsx"));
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
