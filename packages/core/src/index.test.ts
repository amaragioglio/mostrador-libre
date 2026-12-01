import { describe, expect, it } from "vitest";
import { CORE_PACKAGE_NAME } from "./index";

describe("core", () => {
  it("expone su nombre de paquete", () => {
    expect(CORE_PACKAGE_NAME).toBe("@mostrador-libre/core");
  });
});
