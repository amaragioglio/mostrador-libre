import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { SQLInputValue } from "node:sqlite";
import { formatMoney, money } from "@mostrador-libre/core";
import {
  createAuthentication,
  createDatabase,
  createStoreConfiguration,
  saveExchangeRate,
} from "@mostrador-libre/db";
import type { Page, TestInfo } from "@playwright/test";
import { messages } from "../src/i18n";
import { venezuelaConfiguration } from "../src/store/test-fixtures";
import { expect, test } from "./fixtures";
import { signInOwner, testOwnerName, testOwnerPin } from "./user-helpers";

function database(storage: { sqlite: import("node:sqlite").DatabaseSync }) {
  return createDatabase({
    select: async (sql, values) => storage.sqlite.prepare(sql).all(...(values as SQLInputValue[])),
    execute: async (sql, values) => storage.sqlite.prepare(sql).run(...(values as SQLInputValue[])),
  });
}

const t = messages.store;
async function capture(page: Page, info: TestInfo, name: string) {
  if (!process.env.UPDATE_CAPTURES && !process.env.UPDATE_STORE_CAPTURES) return;
  const directory = join(import.meta.dirname, "../../../docs/capturas/issue-56");
  mkdirSync(directory, { recursive: true });
  const dialog = page.getByRole("dialog");
  const modalOpen = (await dialog.count()) > 0;
  if (modalOpen)
    await dialog.evaluate((element) => {
      element.scrollTop = 0;
    });
  await page.screenshot({
    path: join(directory, `${name}-${info.project.name}.png`),
    fullPage: !modalOpen,
  });
}

for (const country of ["AR", "VE"] as const) {
  test(`${country}: primer uso, catálogo, peso, cobro y ticket conservan la configuración sin internet`, async ({
    page,
    storage,
  }, info) => {
    const baseCurrency = country === "AR" ? "ARS" : "USD";
    const locale = country === "AR" ? "es-AR" : "es-VE";
    const name = country === "AR" ? "Almacén Sur" : "Abasto Norte";
    await page.goto("/");
    await page.getByLabel(t.country, { exact: true }).selectOption(country);
    await expect(page.getByLabel(t.baseCurrency, { exact: true })).toHaveValue(baseCurrency);
    await expect(page.getByLabel(t.locale, { exact: true })).toHaveValue(locale);
    await expect(page.getByLabel(t.secondaryCurrency, { exact: true })).toHaveValue(
      country === "AR" ? "" : "VES",
    );
    await page.getByLabel(t.name, { exact: true }).fill(name);
    await page.getByLabel(messages.users.name, { exact: true }).fill(testOwnerName);
    await page.getByLabel(messages.users.pin, { exact: true }).fill(testOwnerPin);
    await capture(page, info, `${country}-01-asistente`);
    await page.getByRole("button", { name: messages.users.setup, exact: true }).click();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    expect(
      storage.sqlite
        .prepare(
          "SELECT name, country, base_currency, secondary_currency, locale FROM store_configuration",
        )
        .all(),
    ).toEqual([
      {
        name,
        country,
        base_currency: baseCurrency,
        secondary_currency: country === "AR" ? null : "VES",
        locale,
      },
    ]);
    const ratePanel = page.getByRole("region", { name: messages.exchangeRate.title });
    if (country === "VE") {
      await expect(
        ratePanel.getByText(messages.exchangeRate.notLoaded, { exact: true }),
      ).toBeVisible();
      await ratePanel.getByText(t.configureRate, { exact: true }).click();
      await expect(ratePanel.getByLabel(messages.exchangeRate.from, { exact: true })).toHaveValue(
        "USD",
      );
      await expect(ratePanel.getByLabel(messages.exchangeRate.to, { exact: true })).toHaveValue(
        "VES",
      );
      await ratePanel.getByLabel(messages.exchangeRate.rate, { exact: true }).fill("36.5");
      await ratePanel
        .getByRole("button", { name: messages.exchangeRate.save, exact: true })
        .click();
      await expect(ratePanel.getByText("1 USD = 36.5 VES", { exact: true })).toBeVisible();
      await ratePanel.getByText(t.configureRate, { exact: true }).click();
    }
    await page.getByRole("button", { name: messages.catalog.create, exact: true }).click();
    await expect(page.getByLabel(messages.catalog.currency, { exact: true })).toHaveValue(
      baseCurrency,
    );
    await page.getByLabel(messages.catalog.name, { exact: true }).fill("Tomate");
    await page.getByLabel(messages.catalog.saleUnit, { exact: true }).selectOption("kg");
    await page.getByLabel(messages.catalog.price, { exact: true }).fill("12,50");
    await page.getByRole("button", { name: messages.catalog.save, exact: true }).click();
    await expect(page.getByRole("button", { name: /Tomate/ })).toContainText(
      formatMoney(money(1250, baseCurrency), locale),
    );
    await capture(page, info, `${country}-02-catalogo`);
    await page.reload();
    await signInOwner(page);
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await page.context().setOffline(true);
    await page.getByRole("button", { name: messages.sale.title, exact: true }).click();
    await expect(page.locator(".showcase-amount")).toContainText(
      formatMoney(money(0, baseCurrency), locale),
    );
    if (country === "VE")
      await expect(ratePanel.getByText("1 USD = 36.5 VES", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Tomate/ }).click();
    if (country === "VE")
      await expect(
        page.getByRole("dialog").getByText("1 USD = 36.5 VES", { exact: true }),
      ).toBeVisible();
    await page.getByLabel(messages.sale.quantity, { exact: true }).fill("0,750");
    await page.getByRole("button", { name: messages.sale.confirmQuantity, exact: true }).click();
    await expect(page.locator(".sale-lines")).toContainText("0,75");
    await expect(page.locator(".showcase-amount")).toContainText(
      formatMoney(money(938, baseCurrency), locale),
    );
    await page.keyboard.press("F2");
    const checkout = page.getByRole("dialog", { name: messages.checkout.title });
    if (country === "VE")
      await expect(checkout.getByText("1 USD = 36.5 VES", { exact: true })).toBeVisible();
    await expect(checkout.getByLabel(messages.checkout.currency, { exact: true })).toHaveValue(
      baseCurrency,
    );
    await checkout.getByRole("button", { name: messages.checkout.exact, exact: true }).click();
    await expect(checkout.getByLabel(messages.checkout.amount, { exact: true })).toHaveValue(
      "9,38",
    );
    await checkout.getByRole("button", { name: messages.checkout.addPayment, exact: true }).click();
    await capture(page, info, `${country}-03-cobro`);
    await checkout.getByRole("button", { name: messages.checkout.confirm, exact: true }).click();
    await expect(
      checkout.getByRole("heading", { name: messages.checkout.calculated }),
    ).toBeVisible();
    await checkout.getByRole("button", { name: messages.checkout.newSale, exact: true }).click();
    await page.getByRole("button", { name: messages.ticket.title, exact: true }).click();
    const ticket = page.getByRole("document", { name: messages.ticket.title });
    await expect(ticket).toContainText(name);
    await expect(ticket).toContainText(formatMoney(money(770, baseCurrency), locale));
    if (country === "VE")
      await expect(ratePanel.getByText("1 USD = 36.5 VES", { exact: true })).toBeVisible();
    await capture(page, info, `${country}-04-ticket`);
    await page.getByRole("button", { name: messages.users.manage, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: messages.users.manage, exact: true }),
    ).toBeVisible();
    if (country === "VE")
      await expect(ratePanel.getByText("1 USD = 36.5 VES", { exact: true })).toBeVisible();
    expect(storage.sqlite.prepare("SELECT count(*) AS n FROM store_configuration").get()).toEqual({
      n: 1,
    });
  });
}

test("rechaza monedas iguales antes de crear el dueño y permite VE sin moneda secundaria", async ({
  page,
  storage,
}) => {
  await page.goto("/");
  await page.getByLabel(t.name, { exact: true }).fill("Abasto");
  await page.getByLabel(t.country, { exact: true }).selectOption("VE");
  await page.getByLabel(t.baseCurrency, { exact: true }).selectOption("VES");
  await page.getByLabel(messages.users.name, { exact: true }).fill(testOwnerName);
  await page.getByLabel(messages.users.pin, { exact: true }).fill(testOwnerPin);
  await page.getByRole("button", { name: messages.users.setup, exact: true }).click();
  await expect(page.getByText(t.errors.secondaryCurrency, { exact: true })).toBeVisible();
  expect(storage.sqlite.prepare("SELECT count(*) AS n FROM users").get()).toEqual({ n: 0 });
  await page.getByLabel(t.secondaryCurrency, { exact: true }).selectOption("");
  await page.getByRole("button", { name: messages.users.setup, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Abasto", exact: true })).toBeVisible();
  expect(
    storage.sqlite
      .prepare("SELECT base_currency, secondary_currency FROM store_configuration")
      .get(),
  ).toEqual({ base_currency: "VES", secondary_currency: null });
});

test("un alta interrumpida se recupera al entrar con el dueño sin duplicarlo", async ({
  page,
  storage,
}) => {
  await page.goto("/");
  await page.getByLabel(t.name, { exact: true }).fill("Abasto");
  await page.getByLabel(messages.users.name, { exact: true }).fill(testOwnerName);
  await page.getByLabel(messages.users.pin, { exact: true }).fill(testOwnerPin);
  storage.failNext = "configurationWrite";
  await page.getByRole("button", { name: messages.users.setup, exact: true }).click();
  await expect(
    page.getByRole("heading", { name: messages.users.signIn, exact: true }),
  ).toBeVisible();
  await signInOwner(page);
  await expect(page.getByText(t.completeHint, { exact: true })).toBeVisible();
  await page.getByLabel(t.name, { exact: true }).fill("Abasto recuperado");
  storage.failNext = "configurationWrite";
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByText(t.errors.save, { exact: true })).toBeVisible();
  await expect(page.getByLabel(t.name, { exact: true })).toHaveValue("Abasto recuperado");
  await page.getByRole("button", { name: t.save, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Abasto recuperado", exact: true })).toBeVisible();
  expect(storage.sqlite.prepare("SELECT count(*) AS n FROM users").get()).toEqual({ n: 1 });
  expect(storage.sqlite.prepare("SELECT count(*) AS n FROM store_configuration").get()).toEqual({
    n: 1,
  });
  storage.failNext = "configurationRead";
  await page.reload();
  await signInOwner(page);
  await expect(page.getByText(t.errors.load, { exact: true })).toBeVisible();
  await expect(page.getByTestId("catalog")).toHaveCount(0);
  storage.failNext = undefined;
  await page.getByRole("button", { name: messages.users.retry, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Abasto recuperado", exact: true })).toBeVisible();
});

test("una instalación anterior exige al dueño completar la configuración", async ({
  page,
  storage,
}) => {
  const db = database(storage);
  await createAuthentication(db).setupOwner({ name: testOwnerName, pin: testOwnerPin });
  await page.goto("/");
  await signInOwner(page);
  await expect(page.getByText(t.completeHint, { exact: true })).toBeVisible();
  await expect(page.getByTestId("catalog")).toHaveCount(0);
});

test("en VE la tasa queda arriba al desplazarse y una tasa de ayer deja de presentarse como vigente", async ({
  page,
  storage,
}) => {
  await page.clock.install({ time: new Date(2026, 11, 3, 12) });
  const db = database(storage);
  await createAuthentication(db).setupOwner({ name: testOwnerName, pin: testOwnerPin });
  await createStoreConfiguration(db, venezuelaConfiguration);
  await saveExchangeRate(db, { from: "USD", to: "VES", rate: "36.5", effectiveAt: "2026-12-03" });
  await page.goto("/");
  await signInOwner(page);
  const panel = page.getByRole("region", { name: messages.exchangeRate.title });
  await expect(panel.getByText("1 USD = 36.5 VES", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: messages.sale.title, exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const bounds = await panel.boundingBox();
  expect(bounds?.y).toBeGreaterThanOrEqual(0);
  expect(bounds?.y).toBeLessThan(200);
  await page.clock.setFixedTime(new Date(2026, 11, 4, 12));
  await page.clock.runFor(60_000);
  await expect(panel.getByText(messages.exchangeRate.notLoaded, { exact: true })).toBeVisible();
  await expect(panel.getByText("1 USD = 36.5 VES", { exact: true })).toHaveCount(0);
  storage.failNext = "rateRead";
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(panel.getByText(messages.exchangeRate.errors.load, { exact: true })).toBeVisible();
  storage.failNext = undefined;
  await panel.getByRole("button", { name: messages.exchangeRate.retry, exact: true }).click();
  await expect(panel.getByText(messages.exchangeRate.notLoaded, { exact: true })).toBeVisible();
});

test("un cajero no completa la configuración pendiente de una instalación anterior", async ({
  page,
  storage,
}) => {
  const authentication = createAuthentication(database(storage));
  const owner = await authentication.setupOwner({ name: testOwnerName, pin: testOwnerPin });
  const session = await authentication.signIn(owner.id, testOwnerPin);
  await authentication.createUser(session, {
    name: "Cajera de prueba",
    pin: "0123",
    role: "cashier",
  });
  await page.goto("/");
  await page
    .getByRole("button", {
      name: `Cajera de prueba · ${messages.users.roles.cashier}`,
      exact: true,
    })
    .click();
  await page.getByLabel(messages.users.pin, { exact: true }).fill("0123");
  await page.getByRole("button", { name: messages.users.enter, exact: true }).click();
  await expect(page.getByText(t.ownerRequired, { exact: true })).toBeVisible();
  await expect(page.getByLabel(t.name, { exact: true })).toHaveCount(0);
  expect(storage.sqlite.prepare("SELECT count(*) AS n FROM store_configuration").get()).toEqual({
    n: 0,
  });
});
