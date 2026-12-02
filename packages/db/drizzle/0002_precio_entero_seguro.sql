PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_products` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`barcode` text,
	`sale_unit` text NOT NULL,
	`price_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "products_price_minor_is_cents" CHECK(typeof("price_minor") = 'integer' and "price_minor" >= 0 and "price_minor" <= 9007199254740991),
	CONSTRAINT "products_sale_unit_is_known" CHECK("sale_unit" in ('unit', 'kg', 'l')),
	CONSTRAINT "products_currency_is_supported" CHECK("currency" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES')),
	CONSTRAINT "products_active_is_boolean" CHECK("active" in (0, 1)),
	CONSTRAINT "products_timestamps_are_integers" CHECK(typeof("created_at") = 'integer' and typeof("updated_at") = 'integer')
);
--> statement-breakpoint
INSERT INTO `__new_products`("id", "name", "barcode", "sale_unit", "price_minor", "currency", "active", "created_at", "updated_at") SELECT "id", "name", "barcode", "sale_unit", "price_minor", "currency", "active", "created_at", "updated_at" FROM `products`;--> statement-breakpoint
DROP TABLE `products`;--> statement-breakpoint
ALTER TABLE `__new_products` RENAME TO `products`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `products_active_barcode_unique` ON `products` (`barcode`) WHERE "active" = 1 and "barcode" is not null;