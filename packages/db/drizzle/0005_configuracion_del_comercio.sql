CREATE TABLE `store_configuration` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`country` text NOT NULL,
	`base_currency` text NOT NULL,
	`secondary_currency` text,
	`locale` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "store_configuration_name_is_valid" CHECK(length(trim("name")) between 1 and 120),
	CONSTRAINT "store_configuration_country_locale_match" CHECK(("country" = 'AR' and "locale" = 'es-AR') or ("country" = 'VE' and "locale" = 'es-VE')),
	CONSTRAINT "store_configuration_base_currency_is_supported" CHECK("base_currency" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES')),
	CONSTRAINT "store_configuration_secondary_currency_is_valid" CHECK("secondary_currency" is null or ("secondary_currency" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES') and "secondary_currency" != "base_currency")),
	CONSTRAINT "store_configuration_timestamps_are_integers" CHECK(typeof("created_at") = 'integer' and typeof("updated_at") = 'integer')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `store_configuration_single_row` ON `store_configuration` ((1));