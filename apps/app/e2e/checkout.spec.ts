import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { SQLInputValue } from "node:sqlite";
import { formatMoney, money } from "@mostrador-libre/core";
import {
  createDatabase,
  createProduct,
  saveExchangeRate,
  toLocalIsoDate,
} from "@mostrador-libre/db";
import type { Page, TestInfo } from "@playwright/test";
import { messages } from "../src/i18n";
import { expect, test } from "./fixtures";
import { setupOwner } from "./user-helpers";

const t = messages.checkout;
function database(storage: { sqlite: import("node:sqlite").DatabaseSync }) {
  return createDatabase({
    select: async (sql, values) => storage.sqlite.prepare(sql).all(...(values as SQLInputValue[])),
    execute: async (sql, values) => {
      storage.sqlite.prepare(sql).run(...(values as SQLInputValue[]));
      return {};
    },
  });
}
async function capture(page: Page, info: TestInfo, name: string) {
  if (!process.env.UPDATE_CAPTURES) return;
  const directory = join(import.meta.dirname, "../../../docs/capturas/issue-33");
  mkdirSync(directory, { recursive: true });
  await page.screenshot({
    path: join(directory, `${name}-${info.project.name}.png`),
    fullPage: true,
  });
}
test.beforeEach(async ({ page, storage }) => {
  await createProduct(database(storage), {
    name: "Arroz",
    barcode: "00123",
    saleUnit: "unit",
    price: { minor: 1000, currency: "USD" },
  });
  await page.goto("/");
  await setupOwner(page);
  await page.getByRole("button", { name: messages.sale.title, exact: true }).click();
  await expect(page.getByRole("button", { name: /Arroz/ })).toBeVisible();
  await page.keyboard.type("00123");
  await page.keyboard.press("Enter");
  await page.keyboard.press("F2");
  await expect(page.getByRole("dialog", { name: t.title })).toBeVisible();
});

test("pago mixto con tasa visible y vuelto en Bs, sin persistir ni alterar stock", async ({
  page,
  storage,
}, info) => {
  await saveExchangeRate(database(storage), {
    from: "USD",
    to: "VES",
    rate: "36.5",
    effectiveAt: toLocalIsoDate(new Date()),
  });
  const changes = storage.sqlite.prepare("select total_changes() as total").get()?.total;
  await page.context().setOffline(true);
  await page.getByLabel(t.amount, { exact: true }).fill("5");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: t.confirm, exact: true })).toBeDisabled();
  await page.getByLabel(t.currency, { exact: true }).selectOption("VES");
  await expect(page.getByText(/1 USD = 36.5 VES/)).toBeVisible();
  await page.getByLabel(t.method, { exact: true }).selectOption("mobile_payment");
  await page.getByRole("button", { name: t.exact, exact: true }).click();
  await expect(page.getByLabel(t.amount, { exact: true })).toHaveValue("182,50");
  await page.getByLabel(t.amount, { exact: true }).fill("200");
  await page.keyboard.press("Enter");
  await page.getByLabel(t.changeCurrency, { exact: true }).selectOption("VES");
  await expect(page.getByLabel(t.change, { exact: true })).toContainText("17,50");
  await capture(page, info, "mixto");
  await page
    .getByRole("button", { name: t.confirm, exact: true })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(page.getByRole("heading", { name: t.calculated })).toBeVisible();
  await expect(page.getByLabel(t.change, { exact: true })).toContainText("17,50");
  await expect(page.getByText(t.notPersisted, { exact: true })).toBeVisible();
  await capture(page, info, "vuelto");
  expect(storage.sqlite.prepare("select total_changes() as total").get()?.total).toBe(changes);
  await page.getByRole("button", { name: t.newSale, exact: true }).click();
  await expect(page.getByLabel(messages.sale.search, { exact: true })).toBeFocused();
  await expect(page.locator(".sale-lines li")).toHaveCount(0);
});

test("valida montos, impide vuelto sin efectivo y conserva configuración de medios", async ({
  page,
}, info) => {
  await page.getByLabel(t.amount, { exact: true }).fill("0");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: t.errors.amount })).toBeVisible();
  await page.getByLabel(t.method, { exact: true }).selectOption("card");
  await page.getByLabel(t.amount, { exact: true }).fill("20");
  await page.keyboard.press("Enter");
  await expect(page.getByText(t.errors.cash, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: t.confirm, exact: true })).toBeDisabled();
  await page.getByRole("button", { name: t.removePayment }).click();
  await page.getByText(t.configure, { exact: true }).click();
  await page.getByRole("checkbox", { name: t.methods.card, exact: true }).uncheck();
  await expect(page.getByLabel(t.method, { exact: true })).toHaveValue("cash");
  await page
    .getByRole("button", { name: formatMoney(money(2000, "USD"), "es-AR"), exact: true })
    .click();
  await page.getByRole("button", { name: t.addPayment, exact: true }).click();
  await expect(page.getByLabel(t.change, { exact: true })).toContainText("10,00");
  await capture(page, info, "efectivo");
  await page.getByRole("button", { name: messages.sale.back, exact: true }).click();
  await expect(page.locator(".sale-lines li")).toHaveCount(1);
  await expect(page.getByLabel(messages.sale.search, { exact: true })).toBeFocused();
  await page.keyboard.press("F2");
  await expect(
    page
      .getByLabel(t.method, { exact: true })
      .getByRole("option", { name: t.methods.card, exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: t.exact, exact: true }).click();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel(t.change, { exact: true })).toContainText("0,00");
});

test("no acepta tasas viejas ni ausentes, reintenta una lectura fallida y descarta respuestas atrasadas", async ({
  page,
  storage,
}) => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  await saveExchangeRate(database(storage), {
    from: "USD",
    to: "VES",
    rate: "30",
    effectiveAt: toLocalIsoDate(yesterday),
  });
  await page.getByLabel(t.currency, { exact: true }).selectOption("VES");
  await expect(page.getByRole("status").filter({ hasText: t.errors.rate })).toBeVisible();
  await expect(page.getByLabel(t.amount, { exact: true })).toBeDisabled();
  await page.getByLabel(t.currency, { exact: true }).selectOption("EUR");
  await expect(page.getByRole("status").filter({ hasText: t.errors.rate })).toBeVisible();
  await saveExchangeRate(database(storage), {
    from: "USD",
    to: "VES",
    rate: "36.5",
    effectiveAt: toLocalIsoDate(new Date()),
  });
  storage.failNext = "rateRead";
  await page.getByLabel(t.currency, { exact: true }).selectOption("VES");
  await expect(page.getByRole("alert").filter({ hasText: t.errors.loadRate })).toBeVisible();
  storage.failNext = undefined;
  await page.getByRole("button", { name: messages.catalog.retry, exact: true }).click();
  await expect(page.getByLabel(t.amount, { exact: true })).toBeEnabled();
  await page.getByLabel(t.currency, { exact: true }).selectOption("EUR");
  await page.getByLabel(t.currency, { exact: true }).selectOption("USD");
  await page.getByRole("button", { name: t.exact, exact: true }).click();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: t.confirm, exact: true })).toBeEnabled();
});
