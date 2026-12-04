import { describe, expect, it } from "vitest";
import {
  authStateSchema,
  canPerform,
  failedPinAttempt,
  isPinLocked,
  MAX_PIN_ATTEMPTS,
  PERMISSIONS,
  PIN_LOCK_DURATION_MS,
  pinSchema,
  type User,
  userInputSchema,
} from "./user";

const cashier: User = {
  id: "019b0000-0000-7000-8000-000000000001",
  name: "Ana",
  role: "cashier",
  active: true,
};
const owner: User = { ...cashier, role: "owner" };

describe("usuarios y permisos", () => {
  it("acepta PIN de 4 a 6 dígitos y conserva ceros iniciales", () => {
    for (const pin of ["0000", "01234", "000123"]) expect(pinSchema.parse(pin)).toBe(pin);
    for (const pin of [
      "",
      "123",
      "1234567",
      "12.34",
      " 1234",
      "1234 ",
      "１２３４",
      "abcd",
      "1234\n",
    ]) {
      expect(pinSchema.safeParse(pin).success).toBe(false);
    }
    expect(userInputSchema.parse({ name: " Ana ", role: "cashier", pin: "0123" }).name).toBe("Ana");
    expect(userInputSchema.safeParse({ name: " ", role: "cashier", pin: "0123" }).success).toBe(
      false,
    );
    expect(userInputSchema.safeParse({ name: "Ana", role: "admin", pin: "0123" }).success).toBe(
      false,
    );
  });

  it("el dueño tiene todos los permisos y un usuario inactivo ninguno", () => {
    for (const permission of PERMISSIONS) {
      expect(canPerform(owner, permission, "otro")).toBe(true);
      expect(canPerform({ ...owner, active: false }, permission, owner.id)).toBe(false);
    }
  });

  it("el cajero vende y solo abre/cierra su propio turno", () => {
    expect(canPerform(cashier, "sale.create")).toBe(true);
    for (const permission of ["cashSession.open", "cashSession.close"] as const) {
      expect(canPerform(cashier, permission, cashier.id)).toBe(true);
      expect(canPerform(cashier, permission, "otro")).toBe(false);
      expect(canPerform(cashier, permission)).toBe(false);
    }
    for (const permission of [
      "sale.void",
      "stock.adjust",
      "product.manage",
      "user.manage",
      "store.configure",
    ] as const) {
      expect(canPerform(cashier, permission)).toBe(false);
    }
  });
});

describe("bloqueo de PIN", () => {
  it("bloquea en el quinto error y no extiende el bloqueo mientras está vigente", () => {
    let state = { failedAttempts: 0, lockedUntil: null as number | null };
    for (let i = 1; i <= MAX_PIN_ATTEMPTS; i++) {
      state = failedPinAttempt(state, 1000);
      expect(state.failedAttempts).toBe(i);
      expect(isPinLocked(state, 1000)).toBe(i === MAX_PIN_ATTEMPTS);
    }
    expect(state.lockedUntil).toBe(1000 + PIN_LOCK_DURATION_MS);
    expect(failedPinAttempt(state, 2000)).toEqual(state);
    expect(Object.isFrozen(state)).toBe(true);
  });

  it("al vencer exactamente el plazo, el próximo error inicia otro contador", () => {
    expect(authStateSchema.safeParse({ failedAttempts: 5, lockedUntil: null }).success).toBe(false);
    const state = { failedAttempts: 5, lockedUntil: 61_000 };
    expect(isPinLocked(state, 60_999)).toBe(true);
    expect(isPinLocked(state, 61_000)).toBe(false);
    expect(failedPinAttempt(state, 61_000)).toEqual({ failedAttempts: 1, lockedUntil: null });
    expect(() => failedPinAttempt(state, -1)).toThrow();
    expect(authStateSchema.safeParse({ failedAttempts: 6, lockedUntil: null }).success).toBe(false);
  });
});
