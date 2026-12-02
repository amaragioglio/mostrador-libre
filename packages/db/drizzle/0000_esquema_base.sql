CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`barcode` text,
	`sale_unit` text NOT NULL,
	`price_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "products_price_minor_is_cents" CHECK(typeof("price_minor") = 'integer' and "price_minor" >= 0),
	CONSTRAINT "products_sale_unit_is_known" CHECK("sale_unit" in ('unit', 'kg', 'l')),
	CONSTRAINT "products_currency_is_supported" CHECK("currency" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES')),
	CONSTRAINT "products_active_is_boolean" CHECK("active" in (0, 1)),
	CONSTRAINT "products_timestamps_are_integers" CHECK(typeof("created_at") = 'integer' and typeof("updated_at") = 'integer')
);
--> statement-breakpoint
CREATE INDEX `products_barcode_idx` ON `products` (`barcode`);--> statement-breakpoint
CREATE TABLE `settings` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "settings_timestamps_are_integers" CHECK(typeof("created_at") = 'integer' and typeof("updated_at") = 'integer')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `settings_key_unique` ON `settings` (`key`);