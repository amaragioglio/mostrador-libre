DROP INDEX `products_barcode_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `products_active_barcode_unique` ON `products` (`barcode`) WHERE "active" = 1 and "barcode" is not null;