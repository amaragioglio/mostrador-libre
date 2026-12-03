import { describe, expect, it } from "vitest";
import { VOID_REASON_MAX_LENGTH, voidReasonSchema } from "./void";

describe("voidReasonSchema", () => {
  it("acepta un motivo y le quita los espacios de los bordes", () => {
    expect(voidReasonSchema.parse("  Cobró de más  ")).toBe("Cobró de más");
  });

  it("rechaza un motivo vacío o solo con espacios", () => {
    expect(() => voidReasonSchema.parse("")).toThrow(/motivo/);
    expect(() => voidReasonSchema.parse("   ")).toThrow(/motivo/);
  });

  it("rechaza un motivo demasiado largo", () => {
    expect(voidReasonSchema.parse("a".repeat(VOID_REASON_MAX_LENGTH))).toHaveLength(
      VOID_REASON_MAX_LENGTH,
    );
    expect(() => voidReasonSchema.parse("a".repeat(VOID_REASON_MAX_LENGTH + 1))).toThrow();
  });
});
