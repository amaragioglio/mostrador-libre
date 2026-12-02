import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getSetting, setSetting } from "./settings";
import { createTestDatabase, type TestDatabase } from "./sqlite.test-helper";

let t: TestDatabase;
beforeEach(() => {
  t = createTestDatabase();
});
afterEach(() => t.close());

const created = new Date("2026-12-02T12:00:00.000Z");
const later = new Date("2026-12-03T09:30:00.000Z");

describe("settings", () => {
  it("devuelve undefined si la clave no existe", async () => {
    expect(await getSetting(t.db, "country")).toBeUndefined();
  });

  it("guarda y lee un valor", async () => {
    await setSetting(t.db, { key: "country", value: "VE" }, created);
    expect(await getSetting(t.db, "country")).toBe("VE");
  });

  it("reemplazar un valor conserva el id y la fecha de creación", async () => {
    await setSetting(t.db, { key: "country", value: "VE" }, created);
    const [before] = t.sqlite.prepare("SELECT id, created_at FROM settings").all();
    await setSetting(t.db, { key: "country", value: "AR" }, later);

    expect(await getSetting(t.db, "country")).toBe("AR");
    expect(t.sqlite.prepare("SELECT * FROM settings").all()).toEqual([
      { ...before, key: "country", value: "AR", updated_at: later.getTime() },
    ]);
  });

  it("valida la clave con core", async () => {
    await expect(setSetting(t.db, { key: " ", value: "x" })).rejects.toThrow(/clave/);
    await expect(getSetting(t.db, "")).rejects.toThrow(/clave/);
  });
});
