import {
  authStateSchema,
  authTimeSchema,
  canPerform,
  failedPinAttempt,
  hashPin,
  isPinLocked,
  type Permission,
  pinHashSchema,
  type User,
  type UserInput,
  userInputSchema,
  userSchema,
  verifyPin,
} from "@mostrador-libre/core";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Database } from "./client";
import { uuidv7 } from "./id";
import { users } from "./schema";

export class AuthenticationError extends Error {
  override name = "AuthenticationError";
  constructor(
    readonly code: "INVALID_PIN" | "LOCKED" | "FORBIDDEN" | "ALREADY_CONFIGURED" | "BUSY",
    readonly lockedUntil?: number,
  ) {
    super(code);
  }
}

export interface UserSession {
  readonly user: User;
}
const publicColumns = { id: users.id, name: users.name, role: users.role, active: users.active };

/** Una sesión en memoria por mostrador. Reiniciar siempre exige un PIN nuevo. */
export function createAuthentication(db: Database, clock: () => number = Date.now) {
  let currentSession: UserSession | undefined;
  let sessionGeneration = 0;

  async function listUsers(): Promise<User[]> {
    const rows = await db
      .select(publicColumns)
      .from(users)
      .where(eq(users.active, true))
      .orderBy(asc(users.name), asc(users.id));
    return rows.map((row) => userSchema.parse(row));
  }

  async function needsSetup(): Promise<boolean> {
    return !(await db.select({ id: users.id }).from(users).limit(1).get());
  }

  async function authorize(
    session: UserSession,
    permission: Permission,
    cashSessionUserId?: string,
  ): Promise<User> {
    if (session !== currentSession) throw new AuthenticationError("FORBIDDEN");
    const row = await db
      .select(publicColumns)
      .from(users)
      .where(eq(users.id, session.user.id))
      .get();
    const user = row && userSchema.parse(row);
    if (!user || !canPerform(user, permission, cashSessionUserId) || session !== currentSession) {
      throw new AuthenticationError("FORBIDDEN");
    }
    return user;
  }

  async function insertUser(input: UserInput, bootstrapOwner: boolean): Promise<User> {
    const valid = userInputSchema.parse(input);
    const now = authTimeSchema.parse(clock());
    const value = {
      id: uuidv7(now),
      name: valid.name,
      role: valid.role,
      pinHash: pinHashSchema.parse(await hashPin(valid.pin)),
      bootstrapOwner,
      createdAt: new Date(now),
      updatedAt: new Date(now),
    };
    await db.insert(users).values(value);
    return userSchema.parse({ ...value, active: true });
  }

  async function setupOwner(input: Omit<UserInput, "role">): Promise<User> {
    if (!(await needsSetup())) throw new AuthenticationError("ALREADY_CONFIGURED");
    try {
      return await insertUser({ ...input, role: "owner" }, true);
    } catch (error) {
      // El índice único protege también frente a dos ventanas concurrentes.
      if (!(await needsSetup())) throw new AuthenticationError("ALREADY_CONFIGURED");
      throw error;
    }
  }

  async function createUser(session: UserSession, input: UserInput): Promise<User> {
    await authorize(session, "user.manage");
    const valid = userInputSchema.parse(input);
    const now = authTimeSchema.parse(clock());
    const pinHash = pinHashSchema.parse(await hashPin(valid.pin));
    await authorize(session, "user.manage");
    const user = userSchema.parse({
      id: uuidv7(now),
      name: valid.name,
      role: valid.role,
      active: true,
    });
    await db
      .insert(users)
      .values({ ...user, pinHash, createdAt: new Date(now), updatedAt: new Date(now) });
    return user;
  }

  async function signIn(id: string, pin: string): Promise<UserSession> {
    const generation = ++sessionGeneration;
    currentSession = undefined;
    // La comparación de versión hace cada intento atómico sin una transacción
    // que dure entre dos llamadas a Rust (ADR 0007): leer y escribir van por separado.
    for (let retry = 0; retry < 8; retry++) {
      const now = authTimeSchema.parse(clock());
      const row = await db
        .select()
        .from(users)
        .where(and(eq(users.id, id), eq(users.active, true)))
        .get();
      if (!row) throw new AuthenticationError("INVALID_PIN");
      const state = authStateSchema.parse(row);
      if (isPinLocked(state, now))
        throw new AuthenticationError("LOCKED", row.lockedUntil ?? undefined);
      const matches = await verifyPin(pin, pinHashSchema.parse(row.pinHash));
      const next = matches
        ? { failedAttempts: 0, lockedUntil: null }
        : failedPinAttempt(state, now);
      const updated = await db
        .update(users)
        .set({
          ...authStateSchema.parse(next),
          authVersion: sql`${users.authVersion} + 1`,
          updatedAt: new Date(now),
        })
        .where(
          and(
            eq(users.id, id),
            eq(users.authVersion, row.authVersion),
            eq(users.active, true),
            eq(users.pinHash, row.pinHash),
          ),
        )
        .returning({ id: users.id })
        .get();
      if (!updated) continue;
      if (!matches)
        throw new AuthenticationError(
          next.lockedUntil === null ? "INVALID_PIN" : "LOCKED",
          next.lockedUntil ?? undefined,
        );
      if (generation !== sessionGeneration) throw new AuthenticationError("FORBIDDEN");
      const session = Object.freeze({ user: userSchema.parse(row) });
      currentSession = session;
      return session;
    }
    throw new AuthenticationError("BUSY");
  }

  function signOut(): void {
    sessionGeneration++;
    currentSession = undefined;
  }

  return { listUsers, needsSetup, setupOwner, createUser, signIn, signOut, authorize };
}

export type Authentication = ReturnType<typeof createAuthentication>;
