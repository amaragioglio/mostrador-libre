import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// ADR 0004: `core` no depende de nadie. Esta prueba complementa la regla de Biome
// (`noRestrictedImports`) y además atrapa imports relativos que salen de `core`.

const coreRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(coreRoot, "src");
const forbiddenPackages = /^@mostrador-libre\/(?!core(\/|$))/;
const importSpecifier =
  /(?:import|export)\s[^"']*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s+["']([^"']+)["']/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|js|mjs|cjs)$/.test(entry.name) ? [path] : [];
  });
}

function importsOf(file: string): string[] {
  const code = readFileSync(file, "utf8");
  return [...code.matchAll(importSpecifier)].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
}

function isForbidden(file: string, specifier: string): boolean {
  if (forbiddenPackages.test(specifier)) return true;
  if (specifier.startsWith(".")) {
    const target = resolve(dirname(file), specifier);
    const fromCore = relative(coreRoot, target);
    return fromCore.startsWith(`..${sep}`) || fromCore === "..";
  }
  return false;
}

describe("arquitectura de core", () => {
  it("no importa de db, ui, apps ni modules", () => {
    const violations = sourceFiles(srcDir).flatMap((file) =>
      importsOf(file)
        .filter((specifier) => isForbidden(file, specifier))
        .map((specifier) => `${relative(coreRoot, file)} -> ${specifier}`),
    );
    expect(violations).toEqual([]);
  });

  it("no declara dependencias de otros paquetes del monorepo", () => {
    const pkg = JSON.parse(readFileSync(join(coreRoot, "package.json"), "utf8")) as Record<
      string,
      Record<string, string> | undefined
    >;
    const deps = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]
      .flatMap((field) => Object.keys(pkg[field] ?? {}))
      .filter((name) => forbiddenPackages.test(name));
    expect(deps).toEqual([]);
  });

  it("detecta imports prohibidos (prueba de la propia regla)", () => {
    const file = join(srcDir, "sale", "sale.ts");
    expect(isForbidden(file, "@mostrador-libre/db")).toBe(true);
    expect(isForbidden(file, "@mostrador-libre/ui/button")).toBe(true);
    expect(isForbidden(file, "../../../db/src/index")).toBe(true);
    expect(isForbidden(file, "../../../../modules/greengrocer")).toBe(true);
    expect(isForbidden(file, "../money")).toBe(false);
    expect(isForbidden(file, "@mostrador-libre/core")).toBe(false);
    expect(isForbidden(file, "zod")).toBe(false);
  });
});
