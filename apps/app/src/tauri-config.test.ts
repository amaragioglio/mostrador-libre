import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Protege la configuración de seguridad de Tauri contra cambios accidentales.
const tauriDir = join(import.meta.dirname, "..", "src-tauri");

type TauriConfig = {
  identifier: string;
  app: {
    withGlobalTauri?: boolean;
    security: { csp: string; capabilities: string[] };
  };
};

type Capability = { identifier: string; windows: string[]; permissions: string[] };

const config = JSON.parse(readFileSync(join(tauriDir, "tauri.conf.json"), "utf8")) as TauriConfig;

function cspDirectives(csp: string): Map<string, string[]> {
  return new Map(
    csp
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .filter((tokens) => tokens[0])
      .map(([name = "", ...values]) => [name, values]),
  );
}

describe("tauri.conf.json", () => {
  it("usa el identificador de la app", () => {
    expect(config.identifier).toBe("com.mostradorlibre.app");
  });

  it("no expone la API de Tauri como global", () => {
    expect(config.app.withGlobalTauri ?? false).toBe(false);
  });

  describe("CSP estricta", () => {
    const csp = config.app.security.csp;
    const directives = cspDirectives(csp);

    it("por defecto solo permite recursos propios", () => {
      expect(directives.get("default-src")).toEqual(["'self'"]);
    });

    it("no permite código en línea, eval ni orígenes comodín", () => {
      expect(csp).not.toMatch(/'unsafe-inline'|'unsafe-eval'|'wasm-unsafe-eval'/);
      expect(csp).not.toMatch(/(^|\s)\*(\s|;|$)/);
    });

    it("no carga nada desde internet", () => {
      expect(csp).not.toMatch(/https?:\/\/(?!ipc\.localhost)/);
    });

    it("bloquea plugins, iframes, formularios externos y cambios de <base>", () => {
      expect(directives.get("object-src")).toEqual(["'none'"]);
      expect(directives.get("frame-src")).toEqual(["'none'"]);
      expect(directives.get("form-action")).toEqual(["'none'"]);
      expect(directives.get("base-uri")).toEqual(["'none'"]);
    });
  });
});

describe("capabilities", () => {
  const capabilitiesDir = join(tauriDir, "capabilities");
  const files = readdirSync(capabilitiesDir).filter((file) => file.endsWith(".json"));
  const capabilities = files.map(
    (file) => JSON.parse(readFileSync(join(capabilitiesDir, file), "utf8")) as Capability,
  );

  it("solo hay las capabilities declaradas en tauri.conf.json", () => {
    expect(capabilities.map((c) => c.identifier).sort()).toEqual(
      [...config.app.security.capabilities].sort(),
    );
  });

  it("solo permite los comandos de la base (ADR 0007) y los respaldos (#6)", () => {
    // La interfaz lee la base, escribe en ella de a una transacción entera y
    // maneja los respaldos de su carpeta fija. Cada permiso nuevo se agrega aquí
    // a propósito, con su issue (AGENTS.md: permisos mínimos).
    for (const capability of capabilities) {
      expect(capability.windows).toEqual(["main"]);
      expect([...capability.permissions].sort()).toEqual([
        "allow-backups",
        "allow-db-select",
        "allow-db-transaction",
      ]);
    }
  });

  it("build.rs declara exactamente esos comandos, así Tauri niega cualquier otro", () => {
    const buildRs = readFileSync(join(tauriDir, "build.rs"), "utf8");
    const commands = buildRs.match(/\.commands\(&\[([^\]]*)\]\)/)?.[1] ?? "";
    expect([...commands.matchAll(/"([^"]+)"/g)].map((match) => match[1])).toEqual([
      "db_select",
      "db_transaction",
      "backup_list",
      "backup_create",
      "backup_restore_check",
      "backup_restore",
    ]);
  });

  it("allow-backups solo agrupa los cuatro comandos de respaldos", () => {
    // Ninguno recibe una ruta: no hace falta el plugin `fs`.
    const toml = readFileSync(join(tauriDir, "permissions", "backups.toml"), "utf8");
    expect(toml).toMatch(/identifier = "allow-backups"/);
    const list = toml.match(/permissions = \[([^\]]*)\]/)?.[1] ?? "";
    expect([...list.matchAll(/"([^"]+)"/g)].map((match) => match[1])).toEqual([
      "allow-backup-list",
      "allow-backup-create",
      "allow-backup-restore-check",
      "allow-backup-restore",
    ]);
  });
});
