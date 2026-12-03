CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`pin_hash` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`bootstrap_owner` integer DEFAULT false NOT NULL,
	`failed_attempts` integer DEFAULT 0 NOT NULL,
	`locked_until` integer,
	`auth_version` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "users_role_is_known" CHECK("role" in ('cashier', 'owner')),
	CONSTRAINT "users_flags_are_boolean" CHECK("active" in (0, 1) and "bootstrap_owner" in (0, 1)),
	CONSTRAINT "users_bootstrap_is_owner" CHECK("bootstrap_owner" = 0 or "role" = 'owner'),
	CONSTRAINT "users_attempts_are_valid" CHECK(typeof("failed_attempts") = 'integer' and "failed_attempts" between 0 and 5),
	CONSTRAINT "users_lock_is_valid" CHECK("locked_until" is null or (typeof("locked_until") = 'integer' and "locked_until" between 0 and 9007199254740991)),
	CONSTRAINT "users_version_is_valid" CHECK(typeof("auth_version") = 'integer' and "auth_version" between 0 and 9007199254740991),
	CONSTRAINT "users_timestamps_are_integers" CHECK(typeof("created_at") = 'integer' and typeof("updated_at") = 'integer')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_bootstrap_owner_unique` ON `users` (`bootstrap_owner`) WHERE "bootstrap_owner" = 1;