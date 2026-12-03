CREATE TABLE `exchange_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`from` text NOT NULL,
	`to` text NOT NULL,
	`rate` text NOT NULL,
	`effective_at` integer NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "exchange_rates_currencies_differ" CHECK("from" != "to"),
	CONSTRAINT "exchange_rates_from_is_supported" CHECK("from" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES')),
	CONSTRAINT "exchange_rates_to_is_supported" CHECK("to" in ('ARS', 'BOB', 'BRL', 'CLP', 'COP', 'CRC', 'DOP', 'EUR', 'GTQ', 'HNL', 'MXN', 'NIO', 'PAB', 'PEN', 'PYG', 'USD', 'UYU', 'VES')),
	CONSTRAINT "exchange_rates_rate_is_text" CHECK(typeof("rate") = 'text'
        and length("rate") > 0
        and "rate" not glob '*[^0-9.]*'
        and "rate" not glob '*..*'
        and "rate" not glob '.*'
        and "rate" not glob '*.'),
	CONSTRAINT "exchange_rates_dates_are_integers" CHECK(typeof("created_at") = 'integer' and typeof("updated_at") = 'integer' and typeof("effective_at") = 'integer')
);
