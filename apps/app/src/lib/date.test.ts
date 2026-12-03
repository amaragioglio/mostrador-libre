import { describe, expect, it } from "vitest";
import { localDateKey } from "./date";

describe("localDateKey", () => {
  it("formatea la fecha local como YYYY-MM-DD", () => {
    expect(localDateKey(new Date(2026, 11, 2))).toBe("2026-12-02");
  });

  it("agrega ceros a mes y día", () => {
    expect(localDateKey(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});
