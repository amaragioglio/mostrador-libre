import { describe, expect, it } from "vitest";
import { settingSchema } from "./setting";

describe("settingSchema", () => {
  it("acepta clave y valor de texto", () => {
    expect(settingSchema.parse({ key: " country ", value: "VE" })).toEqual({
      key: "country",
      value: "VE",
    });
  });

  it("rechaza una clave vacía", () => {
    expect(() => settingSchema.parse({ key: " ", value: "x" })).toThrow(/clave/);
  });

  it("rechaza valores que no son texto", () => {
    expect(() => settingSchema.parse({ key: "country", value: 1 })).toThrow();
  });
});
