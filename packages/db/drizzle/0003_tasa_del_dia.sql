CREATE TABLE `exchange_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`from_currency` text NOT NULL,
	`to_currency` text NOT NULL,
	`rate` text NOT NULL,
	`effective_at` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "exchange_rates_from_currency_is_supported" CHECK("from_currency" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES')),
	CONSTRAINT "exchange_rates_to_currency_is_supported" CHECK("to_currency" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES')),
	CONSTRAINT "exchange_rates_currencies_differ" CHECK("from_currency" <> "to_currency"),
	CONSTRAINT "exchange_rates_rate_is_decimal_text" CHECK(typeof("rate") = 'text' and "rate" <> ''),
	CONSTRAINT "exchange_rates_effective_at_is_text" CHECK(typeof("effective_at") = 'text' and "effective_at" <> ''),
	CONSTRAINT "exchange_rates_created_by_is_text" CHECK(typeof("created_by") = 'text' and "created_by" <> ''),
	CONSTRAINT "exchange_rates_timestamps_are_integers" CHECK(typeof("created_at") = 'integer' and typeof("updated_at") = 'integer')
);
