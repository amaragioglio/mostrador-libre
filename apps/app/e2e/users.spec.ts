import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { messages } from "../src/i18n";
import { expect, test } from "./fixtures";
import { setupOwner, signInOwner, testOwnerName, testOwnerPin } from "./user-helpers";

const t = messages.users;
const captures = join(import.meta.dirname, "../../../docs/capturas/issue-38");
async function capture(page: Page, name: string) {
  if (!process.env.UPDATE_CAPTURES) return;
  mkdirSync(captures, { recursive: true });
  await page.screenshot({ path: join(captures, `${name}.png`), fullPage: true });
}

test("primer dueño, alta de cajero, cambio rápido y permisos sobreviven al reinicio", async ({
  page,
  storage,
}, info) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: t.welcome })).toBeVisible();
  await capture(page, `01-primer-acceso-${info.project.name}`);
  await page.getByRole("button", { name: t.setup, exact: true }).click();
  await expect(page.getByText(t.errors.name, { exact: true })).toBeVisible();
  await page.getByLabel(t.name, { exact: true }).fill(testOwnerName);
  await page.getByLabel(t.pin, { exact: true }).fill("123");
  await page.getByRole("button", { name: t.setup, exact: true }).click();
  await expect(page.getByText(t.errors.pin, { exact: true })).toBeVisible();
  await setupOwner(page);
  await page.getByRole("button", { name: messages.catalog.create, exact: true }).click();
  await page.getByLabel(messages.catalog.name, { exact: true }).fill("Arroz");
  await page.getByLabel(messages.catalog.price, { exact: true }).fill("12,50");
  await page.getByRole("button", { name: messages.catalog.save, exact: true }).click();
  await expect(page.getByTestId("catalog").getByRole("status")).toContainText(
    messages.catalog.created,
  );
  await page.getByRole("button", { name: t.manage, exact: true }).click();
  await page.getByLabel(t.name, { exact: true }).fill("Ana");
  await page.getByLabel(t.pin, { exact: true }).fill("0456");
  await page.getByRole("button", { name: t.create, exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Ana");
  await expect(page.getByLabel(t.pin, { exact: true })).toHaveValue("");
  await capture(page, `02-usuarios-${info.project.name}`);
  const hashes = storage.sqlite.prepare("select pin_hash from users").all();
  expect(hashes).toHaveLength(2);
  for (const row of hashes) expect(row.pin_hash).toMatch(/^pbkdf2-sha256\$600000\$/);
  await page.getByRole("button", { name: t.switchUser }).click();
  await expect(page.getByRole("heading", { name: t.signIn })).toBeVisible();
  await page.getByRole("button", { name: "Ana · Cajero", exact: true }).click();
  await page.getByLabel(t.pin, { exact: true }).fill("0456");
  await page.getByRole("button", { name: t.enter, exact: true }).click();
  await expect(page.getByText(t.readOnlyCatalog, { exact: true })).toBeVisible();
  await expect(page.getByRole("article").filter({ hasText: "Arroz" })).toContainText("ARS");
  await expect(page.getByRole("button", { name: /Arroz.*ARS/ })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: messages.catalog.create, exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: t.manage, exact: true })).toHaveCount(0);
  await capture(page, `03-cajero-${info.project.name}`);
  await page.reload();
  await expect(page.getByRole("heading", { name: t.signIn })).toBeVisible();
  await expect(page.getByText(t.readOnlyCatalog, { exact: true })).toHaveCount(0);
  await signInOwner(page);
  await expect(
    page.getByRole("button", { name: messages.catalog.create, exact: true }),
  ).toBeVisible();
});

test("cinco errores bloquean aunque se recargue; un fallo de disco no concede acceso", async ({
  page,
  storage,
}, info) => {
  await page.goto("/");
  await setupOwner(page);
  await page.getByRole("button", { name: t.switchUser }).click();
  await page
    .getByRole("button", { name: `${testOwnerName} · ${t.roles.owner}`, exact: true })
    .click();
  for (let attempt = 0; attempt < 5; attempt++) {
    await page.getByLabel(t.pin, { exact: true }).fill("9999");
    await page.getByRole("button", { name: t.enter, exact: true }).click();
    await expect(page.getByRole("alert")).toContainText(
      attempt < 4 ? t.errors.invalidPin : t.errors.locked,
    );
  }
  const locked = storage.sqlite.prepare("select failed_attempts, locked_until from users").get();
  expect(locked?.failed_attempts).toBe(5);
  expect(Number(locked?.locked_until)).toBeGreaterThan(Date.now());
  await capture(page, `04-bloqueo-${info.project.name}`);
  await page.reload();
  await page
    .getByRole("button", { name: `${testOwnerName} · ${t.roles.owner}`, exact: true })
    .click();
  await page.getByLabel(t.pin, { exact: true }).fill(testOwnerPin);
  await page.getByRole("button", { name: t.enter, exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(t.errors.locked);
  // Vence solo el bloqueo sintético del test para no esperar un minuto.
  storage.sqlite.prepare("update users set locked_until = ?").run(Date.now() - 1);
  storage.failNext = "write";
  await page.getByLabel(t.pin, { exact: true }).fill(testOwnerPin);
  await page.getByRole("button", { name: t.enter, exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(t.errors.save);
  await expect(page.getByRole("button", { name: t.switchUser })).toHaveCount(0);
  await page.getByLabel(t.pin, { exact: true }).fill(testOwnerPin);
  await page.getByRole("button", { name: t.enter, exact: true }).click();
  await expect(page.getByRole("button", { name: t.switchUser })).toBeVisible();
  expect(storage.sqlite.prepare("select failed_attempts, locked_until from users").get()).toEqual({
    failed_attempts: 0,
    locked_until: null,
  });
});
