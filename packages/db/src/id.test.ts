import { describe, expect, it } from "vitest";
import { uuidv7 } from "./id";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("uuidv7", () => {
  it("tiene el formato de un UUID versión 7, variante RFC 9562", () => {
    for (let i = 0; i < 100; i++) {
      expect(uuidv7()).toMatch(UUID_V7);
    }
  });

  it("guarda la hora en los primeros 48 bits", () => {
    const now = Date.UTC(2026, 11, 2, 12, 0, 0);
    const id = uuidv7(now, new Uint8Array(10));
    expect(Number.parseInt(id.replace(/-/g, "").slice(0, 12), 16)).toBe(now);
    expect(id).toBe(
      `${now
        .toString(16)
        .padStart(12, "0")
        .replace(/^(.{8})(.{4})$/, "$1-$2")}-7000-8000-000000000000`,
    );
  });

  it("usa los bytes al azar sin pisar versión ni variante", () => {
    expect(uuidv7(0, new Uint8Array(10).fill(0xff))).toBe("00000000-0000-7fff-bfff-ffffffffffff");
  });

  it("los IDs de un milisegundo posterior se ordenan después", () => {
    const random = new Uint8Array(10).fill(0xff);
    expect(uuidv7(1_000, random) < uuidv7(1_001, new Uint8Array(10))).toBe(true);
  });

  it("no repite IDs", () => {
    const ids = new Set(Array.from({ length: 10_000 }, () => uuidv7()));
    expect(ids.size).toBe(10_000);
  });

  it("rechaza horas fuera de rango y azar insuficiente", () => {
    expect(() => uuidv7(-1)).toThrow(RangeError);
    expect(() => uuidv7(2 ** 48)).toThrow(RangeError);
    expect(() => uuidv7(1.5)).toThrow(RangeError);
    expect(() => uuidv7(0, new Uint8Array(9))).toThrow(RangeError);
  });
});
