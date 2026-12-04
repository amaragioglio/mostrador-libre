import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAuthentication } from "./authentication";
import { createDatabase } from "./client";
import { createTestDatabase, type TestDatabase } from "./sqlite.test-helper";

let storage: TestDatabase;
let now: number;
beforeEach(() => {
  storage = createTestDatabase();
  now = 1_796_256_000_000;
});
afterEach(() => storage.close());
const ownerInput = { name: "Dueña", pin: "0123" };

async function ready() {
  const authentication = createAuthentication(storage.db, () => now);
  const owner = await authentication.setupOwner(ownerInput);
  const session = await authentication.signIn(owner.id, ownerInput.pin);
  return { authentication, owner, session };
}

describe("autenticación local", () => {
  it("salir durante una comprobación pendiente impide que esa sesión aparezca después", async () => {
    const { owner } = await ready();
    let release: () => void = () => {};
    let started: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const whenStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const delayedDb = createDatabase({
      ...storage.driver,
      async transaction(statements) {
        if (statements.some(({ sql }) => /^update/i.test(sql))) {
          started();
          await gate;
        }
        return storage.driver.transaction(statements);
      },
    });
    const auth = createAuthentication(delayedDb, () => now);
    const pending = auth.signIn(owner.id, ownerInput.pin);
    const rejection = expect(pending).rejects.toMatchObject({ code: "FORBIDDEN" });
    await whenStarted;
    auth.signOut();
    release();
    await rejection;
  });
  it("crea un dueño una sola vez, con UUID v7 y sin PIN en texto plano", async () => {
    const auth = createAuthentication(storage.db, () => now);
    expect(await auth.needsSetup()).toBe(true);
    const owner = await auth.setupOwner(ownerInput);
    expect(owner.role).toBe("owner");
    expect(owner.id).toMatch(/^[\da-f-]{14}7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    expect(await auth.needsSetup()).toBe(false);
    await expect(auth.setupOwner(ownerInput)).rejects.toMatchObject({ code: "ALREADY_CONFIGURED" });
    const row = storage.sqlite
      .prepare("select pin_hash, failed_attempts, locked_until from users")
      .get();
    expect(row?.pin_hash).toMatch(/^pbkdf2-sha256\$600000\$/);
    expect(row?.pin_hash).not.toBe(ownerInput.pin);
    expect(await auth.listUsers()).toEqual([owner]);
    expect(Object.keys(owner).sort()).toEqual(["active", "id", "name", "role"]);
  });

  it("dos altas iniciales simultáneas no crean dos dueños", async () => {
    const results = await Promise.allSettled([
      createAuthentication(storage.db, () => now).setupOwner(ownerInput),
      createAuthentication(storage.db, () => now).setupOwner(ownerInput),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(storage.sqlite.prepare("select count(*) as count from users").get()?.count).toBe(1);
  });

  it("solo el dueño autenticado crea usuarios y el cajero no modifica precios ni otros turnos", async () => {
    const { authentication, session } = await ready();
    const cashier = await authentication.createUser(session, {
      name: "Cajero",
      role: "cashier",
      pin: "456789",
    });
    const cashierSession = await authentication.signIn(cashier.id, "456789");
    await expect(authentication.authorize(cashierSession, "sale.create")).resolves.toEqual(cashier);
    await expect(
      authentication.authorize(cashierSession, "cashSession.close", cashier.id),
    ).resolves.toEqual(cashier);
    for (const permission of [
      "user.manage",
      "product.manage",
      "sale.void",
      "stock.adjust",
    ] as const) {
      await expect(authentication.authorize(cashierSession, permission)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
    await expect(
      authentication.authorize(cashierSession, "cashSession.close", session.user.id),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      authentication.createUser(cashierSession, { name: "Intruso", role: "owner", pin: "1234" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(authentication.authorize(session, "user.manage")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      authentication.authorize({ user: session.user }, "user.manage"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    authentication.signOut();
    await expect(authentication.authorize(cashierSession, "sale.create")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("bloquea al quinto error, persiste al reiniciar y permite entrar al vencer el plazo", async () => {
    const { authentication, owner, session } = await ready();
    const cashier = await authentication.createUser(session, {
      name: "Otro",
      role: "cashier",
      pin: "5678",
    });
    authentication.signOut();
    for (let i = 0; i < 5; i++) {
      const restarted = createAuthentication(storage.db, () => now);
      await expect(restarted.signIn(owner.id, "9999")).rejects.toMatchObject({
        code: i < 4 ? "INVALID_PIN" : "LOCKED",
      });
    }
    const restarted = createAuthentication(storage.db, () => now);
    await restarted.signIn(cashier.id, "5678");
    now += 59_999;
    await expect(restarted.signIn(owner.id, ownerInput.pin)).rejects.toMatchObject({
      code: "LOCKED",
    });
    now++;
    const unlocked = await restarted.signIn(owner.id, ownerInput.pin);
    expect(unlocked.user.id).toBe(owner.id);
    expect(
      storage.sqlite
        .prepare("select failed_attempts, locked_until from users where id = ?")
        .get(owner.id),
    ).toEqual({ failed_attempts: 0, locked_until: null });
  });

  it("un PIN correcto borra los errores anteriores; un formato inválido también cuenta como error", async () => {
    const { authentication, owner } = await ready();
    await expect(authentication.signIn(owner.id, " ")).rejects.toMatchObject({
      code: "INVALID_PIN",
    });
    expect(storage.sqlite.prepare("select failed_attempts from users").get()?.failed_attempts).toBe(
      1,
    );
    await authentication.signIn(owner.id, ownerInput.pin);
    expect(storage.sqlite.prepare("select failed_attempts from users").get()?.failed_attempts).toBe(
      0,
    );
  });

  it("los intentos concurrentes no pierden incrementos", async () => {
    const { owner } = await ready();
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        createAuthentication(storage.db, () => now).signIn(owner.id, "9999"),
      ),
    );
    expect(results.every((result) => result.status === "rejected")).toBe(true);
    expect(storage.sqlite.prepare("select failed_attempts, locked_until from users").get()).toEqual(
      { failed_attempts: 5, locked_until: now + 60_000 },
    );
  }, 15_000);

  it("no entrega una sesión si falla la escritura y vuelve a comprobar usuarios desactivados", async () => {
    const { authentication, owner, session } = await ready();
    const brokenDb = createDatabase({
      ...storage.driver,
      async transaction(statements) {
        if (statements.some(({ sql }) => /^update/i.test(sql))) {
          throw new Error("Fallo sintético de disco");
        }
        return storage.driver.transaction(statements);
      },
    });
    const broken = createAuthentication(brokenDb, () => now);
    await expect(broken.signIn(owner.id, ownerInput.pin)).rejects.toMatchObject({
      cause: expect.objectContaining({ message: "Fallo sintético de disco" }),
    });
    await expect(broken.authorize(session, "user.manage")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    storage.sqlite.prepare("update users set active = 0 where id = ?").run(owner.id);
    await expect(authentication.authorize(session, "user.manage")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(authentication.signIn(owner.id, ownerInput.pin)).rejects.toMatchObject({
      code: "INVALID_PIN",
    });
    expect(await authentication.listUsers()).toEqual([]);
    expect(await authentication.needsSetup()).toBe(false);
  });
});
