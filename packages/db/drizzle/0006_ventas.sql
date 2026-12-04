CREATE TABLE `sale_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`position` integer NOT NULL,
	`product_id` text NOT NULL,
	`product_name` text NOT NULL,
	`quantity_milli` integer NOT NULL,
	`unit` text NOT NULL,
	`unit_price_minor` integer NOT NULL,
	`line_total_minor` integer NOT NULL,
	`fixed_total_minor` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sale_lines_position_is_valid" CHECK(typeof("position") = 'integer' and "position" between 0 and 9007199254740991),
	CONSTRAINT "sale_lines_product_name_is_text" CHECK(typeof("product_name") = 'text' and length(trim("product_name")) > 0),
	CONSTRAINT "sale_lines_quantity_is_milli" CHECK(typeof("quantity_milli") = 'integer' and "quantity_milli" between 1 and 9007199254740991),
	CONSTRAINT "sale_lines_unit_is_known" CHECK("unit" in ('unit', 'kg', 'l')),
	CONSTRAINT "sale_lines_unit_price_is_cents" CHECK(typeof("unit_price_minor") = 'integer' and "unit_price_minor" between 0 and 9007199254740991),
	CONSTRAINT "sale_lines_total_is_cents" CHECK(typeof("line_total_minor") = 'integer' and "line_total_minor" between 0 and 9007199254740991),
	CONSTRAINT "sale_lines_fixed_total_is_valid" CHECK("fixed_total_minor" is null
        or (typeof("fixed_total_minor") = 'integer' and "fixed_total_minor" between 0 and 9007199254740991
          and "fixed_total_minor" = "line_total_minor")),
	CONSTRAINT "sale_lines_created_at_is_integer" CHECK(typeof("created_at") = 'integer')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sale_lines_sale_position_unique` ON `sale_lines` (`sale_id`,`position`);--> statement-breakpoint
CREATE TABLE `sale_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`position` integer NOT NULL,
	`method` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`rate_from` text,
	`rate_to` text,
	`rate` text,
	`rate_effective_at` text,
	`value_minor` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sale_payments_position_is_valid" CHECK(typeof("position") = 'integer' and "position" between 0 and 9007199254740991),
	CONSTRAINT "sale_payments_method_is_known" CHECK("method" in ('cash', 'mobile_payment', 'transfer', 'card', 'zelle', 'other')),
	CONSTRAINT "sale_payments_amount_is_cents" CHECK(typeof("amount_minor") = 'integer' and "amount_minor" between 1 and 9007199254740991),
	CONSTRAINT "sale_payments_currency_is_supported" CHECK("currency" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES')),
	CONSTRAINT "sale_payments_rate_is_valid" CHECK((("rate_from" is null and "rate_to" is null and "rate" is null and "rate_effective_at" is null)
        or ("rate_from" is not null and "rate_to" is not null
          and "rate" is not null and "rate_effective_at" is not null
          and "rate_from" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES') and "rate_to" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES')
          and "rate_from" != "rate_to"
          and typeof("rate") = 'text'
        and length("rate") > 0
        and "rate" not glob '*[^0-9.]*'
        and "rate" not glob '*..*'
        and "rate" not glob '.*'
        and "rate" not glob '*.'
        and instr(substr("rate", instr("rate", '.') + 1), '.') = 0
        and "rate" glob '*[1-9]*'
          and typeof("rate_effective_at") = 'text' and "rate_effective_at" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*'))
        and ("rate" is null or "currency" in ("rate_from", "rate_to"))),
	CONSTRAINT "sale_payments_value_is_cents" CHECK(typeof("value_minor") = 'integer' and "value_minor" between 0 and 9007199254740991),
	CONSTRAINT "sale_payments_created_at_is_integer" CHECK(typeof("created_at") = 'integer')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sale_payments_sale_position_unique` ON `sale_payments` (`sale_id`,`position`);--> statement-breakpoint
CREATE TABLE `sales` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_date` text NOT NULL,
	`currency` text NOT NULL,
	`total_minor` integer NOT NULL,
	`paid_minor` integer NOT NULL,
	`change_minor` integer,
	`change_currency` text,
	`change_rate_from` text,
	`change_rate_to` text,
	`change_rate` text,
	`change_rate_effective_at` text,
	`sold_by` text NOT NULL,
	`voided_at` integer,
	`voided_by` text,
	`void_reason` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`sold_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sales_sale_date_is_date" CHECK(typeof("sale_date") = 'text' and "sale_date" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "sales_currency_is_supported" CHECK("currency" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES')),
	CONSTRAINT "sales_total_minor_is_cents" CHECK(typeof("total_minor") = 'integer' and "total_minor" between 0 and 9007199254740991),
	CONSTRAINT "sales_paid_covers_total" CHECK(typeof("paid_minor") = 'integer' and "paid_minor" between 0 and 9007199254740991 and "paid_minor" >= "total_minor"),
	CONSTRAINT "sales_change_is_valid" CHECK(("change_minor" is null and "change_currency" is null)
        or (typeof("change_minor") = 'integer' and "change_minor" between 1 and 9007199254740991
          and "change_currency" is not null
          and "change_currency" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES'))),
	CONSTRAINT "sales_change_rate_is_valid" CHECK((("change_rate_from" is null and "change_rate_to" is null and "change_rate" is null and "change_rate_effective_at" is null)
        or ("change_rate_from" is not null and "change_rate_to" is not null
          and "change_rate" is not null and "change_rate_effective_at" is not null
          and "change_rate_from" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES') and "change_rate_to" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES')
          and "change_rate_from" != "change_rate_to"
          and typeof("change_rate") = 'text'
        and length("change_rate") > 0
        and "change_rate" not glob '*[^0-9.]*'
        and "change_rate" not glob '*..*'
        and "change_rate" not glob '.*'
        and "change_rate" not glob '*.'
        and instr(substr("change_rate", instr("change_rate", '.') + 1), '.') = 0
        and "change_rate" glob '*[1-9]*'
          and typeof("change_rate_effective_at") = 'text' and "change_rate_effective_at" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*'))
        and (("change_currency" is null or "change_currency" = "currency") = ("change_rate" is null))
        and ("change_rate" is null
          or ("currency" in ("change_rate_from", "change_rate_to")
            and "change_currency" in ("change_rate_from", "change_rate_to")))),
	CONSTRAINT "sales_void_is_complete" CHECK(("voided_at" is null and "voided_by" is null and "void_reason" is null)
        or (typeof("voided_at") = 'integer' and "voided_by" is not null
          and typeof("void_reason") = 'text' and length(trim("void_reason")) > 0)),
	CONSTRAINT "sales_timestamps_are_integers" CHECK(typeof("created_at") = 'integer' and typeof("updated_at") = 'integer')
);
--> statement-breakpoint
CREATE INDEX `sales_sale_date_idx` ON `sales` (`sale_date`,`created_at`);--> statement-breakpoint
-- Regla 6 de AGENTS.md: una venta nunca se borra ni se reescribe; solo se anula.
-- drizzle-kit no genera triggers: estas sentencias se agregaron a mano a la migración
-- generada, antes de publicarla. No cambian el snapshot del esquema.
CREATE TRIGGER `sales_no_delete` BEFORE DELETE ON `sales`
BEGIN
	SELECT RAISE(ABORT, 'sale_is_permanent: una venta no se borra, se anula');
END;--> statement-breakpoint
CREATE TRIGGER `sale_lines_no_delete` BEFORE DELETE ON `sale_lines`
BEGIN
	SELECT RAISE(ABORT, 'sale_is_permanent: una línea de venta no se borra');
END;--> statement-breakpoint
CREATE TRIGGER `sale_payments_no_delete` BEFORE DELETE ON `sale_payments`
BEGIN
	SELECT RAISE(ABORT, 'sale_is_permanent: un pago de venta no se borra');
END;--> statement-breakpoint
CREATE TRIGGER `sale_lines_no_update` BEFORE UPDATE ON `sale_lines`
BEGIN
	SELECT RAISE(ABORT, 'sale_is_permanent: una línea de venta no se modifica');
END;--> statement-breakpoint
CREATE TRIGGER `sale_payments_no_update` BEFORE UPDATE ON `sale_payments`
BEGIN
	SELECT RAISE(ABORT, 'sale_is_permanent: un pago de venta no se modifica');
END;--> statement-breakpoint
CREATE TRIGGER `sales_void_once` BEFORE UPDATE ON `sales`
WHEN OLD.`voided_at` IS NOT NULL
BEGIN
	SELECT RAISE(ABORT, 'sale_already_voided: la venta ya está anulada');
END;--> statement-breakpoint
CREATE TRIGGER `sales_only_void` BEFORE UPDATE ON `sales`
WHEN NEW.`voided_at` IS NULL
	OR NEW.`id` IS NOT OLD.`id`
	OR NEW.`sale_date` IS NOT OLD.`sale_date`
	OR NEW.`currency` IS NOT OLD.`currency`
	OR NEW.`total_minor` IS NOT OLD.`total_minor`
	OR NEW.`paid_minor` IS NOT OLD.`paid_minor`
	OR NEW.`change_minor` IS NOT OLD.`change_minor`
	OR NEW.`change_currency` IS NOT OLD.`change_currency`
	OR NEW.`change_rate_from` IS NOT OLD.`change_rate_from`
	OR NEW.`change_rate_to` IS NOT OLD.`change_rate_to`
	OR NEW.`change_rate` IS NOT OLD.`change_rate`
	OR NEW.`change_rate_effective_at` IS NOT OLD.`change_rate_effective_at`
	OR NEW.`sold_by` IS NOT OLD.`sold_by`
	OR NEW.`created_at` IS NOT OLD.`created_at`
BEGIN
	SELECT RAISE(ABORT, 'sale_is_permanent: de una venta solo se registra su anulación');
END;--> statement-breakpoint
-- INSERT OR REPLACE (o REPLACE INTO) borra la fila que choca y escribe otra, pero ese
-- DELETE implícito no dispara los triggers de arriba salvo con recursive_triggers.
-- Estos frenan antes: un INSERT que choca con una fila ya guardada (por id o por
-- su posición en la venta) se rechaza, se resuelva como se resuelva el conflicto.
CREATE TRIGGER `sales_no_replace` BEFORE INSERT ON `sales`
WHEN EXISTS (SELECT 1 FROM `sales` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'sale_is_permanent: una venta guardada no se reemplaza');
END;--> statement-breakpoint
CREATE TRIGGER `sale_lines_no_replace` BEFORE INSERT ON `sale_lines`
WHEN EXISTS (
	SELECT 1 FROM `sale_lines`
	WHERE `id` = NEW.`id` OR (`sale_id` = NEW.`sale_id` AND `position` = NEW.`position`)
)
BEGIN
	SELECT RAISE(ABORT, 'sale_is_permanent: una línea de venta no se reemplaza');
END;--> statement-breakpoint
CREATE TRIGGER `sale_payments_no_replace` BEFORE INSERT ON `sale_payments`
WHEN EXISTS (
	SELECT 1 FROM `sale_payments`
	WHERE `id` = NEW.`id` OR (`sale_id` = NEW.`sale_id` AND `position` = NEW.`position`)
)
BEGIN
	SELECT RAISE(ABORT, 'sale_is_permanent: un pago de venta no se reemplaza');
END;
