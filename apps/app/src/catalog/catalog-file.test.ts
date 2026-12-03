import { describe, expect, it } from "vitest";
import { decodeCsv } from "./catalog-file";

describe("decodeCsv", () => {
  it("lee UTF-8 sin cambios", () => {
    const bytes = new TextEncoder().encode("Arroz;Ñandú;12,50");
    expect(decodeCsv(bytes.buffer)).toBe("Arroz;Ñandú;12,50");
  });

  it("cae a Windows-1252 cuando el archivo es ANSI (Latin-1)", () => {
    // "Ñandú" en Windows-1252: 0xD1 0x61 0x6E 0x64 0xFA.
    const bytes = Uint8Array.from([0xd1, 0x61, 0x6e, 0x64, 0xfa]);
    expect(decodeCsv(bytes.buffer)).toBe("Ñandú");
  });
});
