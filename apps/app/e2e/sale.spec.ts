import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { SQLInputValue } from "node:sqlite";
import { createDatabase, createProduct } from "@mostrador-libre/db";
import { messages } from "../src/i18n";
import { expect, test } from "./fixtures";
import { setupOwner } from "./user-helpers";

const t = messages.sale;
test.beforeEach(async ({ page, storage }) => {
  const db = createDatabase({
    select: async (sql, values = []) =>
      storage.sqlite.prepare(sql).all(...(values as SQLInputValue[])),
    execute: async (sql, values = []) => {
      storage.sqlite.prepare(sql).run(...(values as SQLInputValue[]));
      return {};
    },
  });
  for (const product of [
    {
      name: "Arroz",
      barcode: "00123",
      saleUnit: "unit" as const,
      price: { minor: 1250, currency: "ARS" as const },
    },
    {
      name: "Arroz integral",
      barcode: "001234",
      saleUnit: "unit" as const,
      price: { minor: 2000, currency: "ARS" as const },
    },
    {
      name: "Tomate",
      barcode: "00999",
      saleUnit: "kg" as const,
      price: { minor: 399, currency: "ARS" as const },
    },
    {
      name: "Importado",
      barcode: "00888",
      saleUnit: "unit" as const,
      price: { minor: 100, currency: "USD" as const },
    },
  ])
    await createProduct(db, product);
  await page.goto("/");
  await setupOwner(page);
  await page.getByRole("button", { name: t.title, exact: true }).click();
  await expect(page.getByRole("button", { name: /Tomate/ })).toBeVisible();
});

test("lector, multiplicador, búsqueda, edición y atajos sin escribir ventas", async ({
  page,
  storage,
}, info) => {
  const initialChanges = storage.sqlite.prepare("select total_changes() as total").get()?.total;
  const search = page.getByLabel(t.search, { exact: true });
  await expect(search).toBeFocused();
  await page.getByRole("button", { name: messages.showcase.theme }).click();
  await expect(search).toBeFocused();
  await page.getByRole("button", { name: messages.showcase.theme }).click();
  await expect(search).toBeFocused();
  await page.keyboard.type("3*00123");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel(t.total, { exact: true })).toContainText("37,50");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await page.keyboard.type("00123");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel(t.total, { exact: true })).toContainText("50,00");
  await search.fill("Arroz");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText(t.errors.match);
  await search.fill("desconocido");
  await page.keyboard.press("Enter");
  await expect(search).toBeFocused();
  await search.fill("0*00123");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText(t.errors.search);
  await search.fill("00888");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText(t.errors.currency);
  await search.fill("");
  await page.getByRole("button", { name: t.editQuantity, exact: true }).first().click();
  await page.getByLabel(t.quantity, { exact: true }).fill("2");
  await page.keyboard.press("Enter");
  await expect(search).toBeFocused();
  await expect(page.getByLabel(t.total, { exact: true })).toContainText("37,50");
  await page.getByRole("button", { name: t.remove, exact: true }).last().click();
  await expect(search).toBeFocused();
  await expect(page.getByLabel(t.total, { exact: true })).toContainText("25,00");
  if (process.env.UPDATE_CAPTURES) {
    const dir = join(import.meta.dirname, "../../../docs/capturas/issue-32");
    mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: join(dir, `venta-${info.project.name}.png`), fullPage: true });
  }
  await page.keyboard.press("F2");
  await expect(page.getByRole("dialog", { name: t.chargeTitle })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: t.clearTitle })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".sale-lines li")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: t.confirmClear }).click();
  await expect(page.locator(".sale-lines li")).toHaveCount(0);
  await expect(search).toBeFocused();
  expect(storage.sqlite.prepare("select count(*) as total from products").get()?.total).toBe(4);
  expect(storage.sqlite.prepare("select total_changes() as total").get()?.total).toBe(
    initialChanges,
  );
});

test("peso con teclado físico y numérico, validación y cancelación", async ({ page }, info) => {
  const search = page.getByLabel(t.search, { exact: true });
  await page.keyboard.type("00999");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: t.weightTitle });
  await expect(dialog).toBeVisible();
  await page.getByRole("button", { name: t.confirmQuantity }).click();
  await expect(page.getByText(t.errors.quantity, { exact: true })).toBeVisible();
  await page.getByLabel(t.quantity, { exact: true }).fill("0,7500");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.getByLabel(t.quantity, { exact: true }).fill("0.750");
  if (process.env.UPDATE_CAPTURES) {
    const dir = join(import.meta.dirname, "../../../docs/capturas/issue-32");
    mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: join(dir, `peso-${info.project.name}.png`), fullPage: true });
  }
  await page.keyboard.press("Enter");
  await expect(page.getByLabel(t.total, { exact: true })).toContainText("2,99");
  await expect(search).toBeFocused();
  await page.keyboard.type("00999");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  await page.keyboard.type("00999");
  await page.keyboard.press("Enter");
  const keypad = page.getByRole("group", { name: t.keypad });
  await keypad.getByRole("button", { name: "1", exact: true }).click();
  await page.getByRole("button", { name: t.confirmQuantity }).click();
  await expect(page.getByLabel(t.total, { exact: true })).toContainText("6,98");
  await expect(search).toBeFocused();
  await page.getByRole("button", { name: messages.catalog.title, exact: true }).click();
  await page.getByRole("button", { name: t.title, exact: true }).click();
  await expect(page.locator(".sale-lines li")).toHaveCount(2);
  await expect(search).toBeFocused();
});
