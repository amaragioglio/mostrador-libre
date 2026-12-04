import { z } from "zod";

export const USER_ROLES = ["cashier", "owner"] as const;
export const userRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof userRoleSchema>;
export const pinSchema = z.string().regex(/^[0-9]{4,6}$/, "El PIN debe tener entre 4 y 6 dígitos");
export const userInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  role: userRoleSchema,
  pin: pinSchema,
});
export type UserInput = z.input<typeof userInputSchema>;

/** Datos públicos: nunca incluyen PIN, hash ni sal. */
export const userSchema = z
  .object({
    id: z.uuidv7(),
    name: z.string().trim().min(1).max(80),
    role: userRoleSchema,
    active: z.boolean(),
  })
  .readonly();
export type User = z.infer<typeof userSchema>;

export const PERMISSIONS = [
  "sale.create",
  "cashSession.open",
  "cashSession.close",
  "sale.void",
  "stock.adjust",
  "product.manage",
  "user.manage",
  "store.configure",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** El dueño puede operar cualquier turno; el cajero, solamente el suyo. */
export function canPerform(
  user: User,
  permission: Permission,
  cashSessionUserId?: string,
): boolean {
  if (!user.active) return false;
  if (user.role === "owner") return true;
  if (permission === "sale.create") return true;
  return (
    (permission === "cashSession.open" || permission === "cashSession.close") &&
    cashSessionUserId === user.id
  );
}

export const MAX_PIN_ATTEMPTS = 5;
export const PIN_LOCK_DURATION_MS = 60_000;
export const authStateSchema = z
  .object({
    failedAttempts: z.number().int().min(0).max(MAX_PIN_ATTEMPTS),
    lockedUntil: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),
  })
  .refine(
    (state) => (state.failedAttempts === MAX_PIN_ATTEMPTS) === (state.lockedUntil !== null),
    "El bloqueo y el contador de errores deben coincidir",
  );
export type AuthState = z.infer<typeof authStateSchema>;
export const authTimeSchema = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER - PIN_LOCK_DURATION_MS);

export function isPinLocked(state: AuthState, now: number): boolean {
  return state.lockedUntil !== null && state.lockedUntil > now;
}

/** Función pura: el repositorio persiste este estado antes de responder. */
export function failedPinAttempt(state: AuthState, now: number): AuthState {
  authStateSchema.parse(state);
  authTimeSchema.parse(now);
  if (isPinLocked(state, now)) return Object.freeze({ ...state });
  const failedAttempts = (state.lockedUntil !== null ? 0 : state.failedAttempts) + 1;
  return Object.freeze({
    failedAttempts,
    lockedUntil: failedAttempts >= MAX_PIN_ATTEMPTS ? now + PIN_LOCK_DURATION_MS : null,
  });
}
