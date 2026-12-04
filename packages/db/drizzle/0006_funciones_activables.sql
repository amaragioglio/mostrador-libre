CREATE TABLE `store_features` (
	`id` text PRIMARY KEY NOT NULL,
	`feature_id` text NOT NULL,
	`enabled` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "store_features_feature_id_is_valid" CHECK(length("feature_id") between 3 and 80 and "feature_id" glob '[a-z]*.[a-z]*' and "feature_id" not glob '*[^a-zA-Z0-9.]*'),
	CONSTRAINT "store_features_enabled_is_boolean" CHECK("enabled" in (0, 1)),
	CONSTRAINT "store_features_timestamps_are_integers" CHECK(typeof("created_at") = 'integer' and typeof("updated_at") = 'integer')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `store_features_feature_id_unique` ON `store_features` (`feature_id`);--> statement-breakpoint
ALTER TABLE `store_configuration` ADD `business_type` text DEFAULT 'general' NOT NULL CONSTRAINT "store_configuration_business_type_is_known" CHECK("business_type" in ('general', 'greengrocer', 'butcher'));