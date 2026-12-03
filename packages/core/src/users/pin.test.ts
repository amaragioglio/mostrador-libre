import { pbkdf2Sync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashPin, PIN_HASH_ITERATIONS, pinHashSchema, verifyPin } from "./pin";

describe("hash de PIN", () => {
  it("usa una sal distinta por alta y verifica sin exponer el PIN", async () => {
    const [first, second] = await Promise.all([hashPin("001234"), hashPin("001234")]);
    expect(first).not.toBe(second);
    expect(pinHashSchema.safeParse(first).success).toBe(true);
    expect(await verifyPin("001234", first)).toBe(true);
    expect(await verifyPin("001235", first)).toBe(false);
    expect(await verifyPin("1234", first)).toBe(false);
  });

  it("coincide con PBKDF2 de Node y rechaza formato roto sin degradar el algoritmo", async () => {
    const salt = Buffer.alloc(16, 7);
    const expected = pbkdf2Sync("0123", salt, PIN_HASH_ITERATIONS, 32, "sha256").toString("hex");
    const encoded = `pbkdf2-sha256$600000$${salt.toString("hex")}$${expected}`;
    expect(await verifyPin("0123", encoded)).toBe(true);
    expect(await verifyPin("abcd", encoded)).toBe(false);
    await expect(verifyPin("0123", "0123")).rejects.toThrow();
    await expect(verifyPin("0123", encoded.replace("600000", "1"))).rejects.toThrow();
    await expect(hashPin("123")).rejects.toThrow();
  });
});
